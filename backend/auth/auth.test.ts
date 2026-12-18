import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { authenticateCredentials, isCurrentSession, type CredentialUser } from "@/backend/auth/auth-logic";
import { hashPassword, verifyPassword } from "@/backend/auth/password";
import { logoutFromApplication } from "@/frontend/auth/logout-button";
import { createLoginRateLimiter, LOGIN_LIMITS, postgresLoginAttemptStore, type LoginAttemptStore } from "@/backend/auth/login-rate-limit";
import { prisma } from "@/backend/db/prisma";

const baseUser: CredentialUser = {
  id: "d0d0a8b6-0d37-46cd-b418-4de78ea7e45f",
  fullName: "Test Owner",
  email: "owner@example.test",
  passwordHash: "hash-ok",
  isActive: true,
  authVersion: 2,
};

export async function runAuthenticationTests() {
  const verify = async (password: string, hash: string) => password === "correct password" && hash === "hash-ok";
  const deps = {
    findByEmail: async (email: string) => email === baseUser.email ? baseUser : null,
    verifyPassword: verify,
    getDummyHash: async () => "dummy-hash",
  };

  assert.deepEqual(
    await authenticateCredentials("OWNER@example.test", "correct password", deps),
    { id: baseUser.id, name: baseUser.fullName, email: baseUser.email, authVersion: 2 },
    "valid login returns only the expected identity fields",
  );
  const wrongPasswordResult = await authenticateCredentials(baseUser.email, "wrong password", deps);
  const unknownEmailResult = await authenticateCredentials("unknown@example.test", "correct password", deps);
  assert.equal(wrongPasswordResult, null, "incorrect password is rejected");
  assert.equal(unknownEmailResult, null, "unknown email is rejected");
  assert.deepEqual(unknownEmailResult, wrongPasswordResult, "unknown email and incorrect password expose the same failure result");
  const inactiveDeps = { ...deps, findByEmail: async () => ({ ...baseUser, isActive: false }) };
  const inactiveResult = await authenticateCredentials(baseUser.email, "correct password", inactiveDeps);
  assert.equal(inactiveResult, null, "inactive user is rejected");
  assert.deepEqual(inactiveResult, wrongPasswordResult, "inactive accounts expose the same failure result");

  const persistedBuckets = new Map<string, { key: string; failures: number; windowStartedAt: Date; blockedUntil: Date | null }>();
  let clock = new Date("2026-12-18T12:00:00.000Z");
  const bucketKey = (kind: "account" | "network", identity: string) => createHmac("sha256", "test-only-secret").update(`${kind}:${identity}`).digest("hex");
  const attemptStore: LoginAttemptStore = {
    reserve: async (key, now, windowMs, maximumFailures, blockMs) => {
      const previous = persistedBuckets.get(key);
      const activeBlock = Boolean(previous?.blockedUntil && previous.blockedUntil > now);
      const expiredBlock = Boolean(previous?.blockedUntil && previous.blockedUntil <= now);
      const expiredWindow = Boolean(previous && now.getTime() - previous.windowStartedAt.getTime() >= windowMs);
      const reset = !previous || expiredBlock || (!activeBlock && expiredWindow);
      const failures = reset ? 1 : activeBlock ? Math.max(previous!.failures, maximumFailures + 1) : previous!.failures + 1;
      persistedBuckets.set(key, {
        key,
        failures,
        windowStartedAt: reset ? now : previous!.windowStartedAt,
        blockedUntil: activeBlock ? previous!.blockedUntil : reset ? null : failures >= maximumFailures ? new Date(now.getTime() + blockMs) : previous!.blockedUntil,
      });
      return failures;
    },
    clear: async (keys) => keys.forEach((key) => persistedBuckets.delete(key)),
  };
  const limiter = createLoginRateLimiter(attemptStore, "test-only-secret", () => clock);
  const limitedDependencies = { ...deps, rateLimiter: limiter, networkAddress: "192.0.2.15" };
  for (let attempt = 0; attempt < LOGIN_LIMITS.account.maximumFailures; attempt++) {
    assert.equal(await authenticateCredentials(baseUser.email, "wrong password", limitedDependencies), null, "failed attempts share the same generic response");
    if (attempt < LOGIN_LIMITS.account.maximumFailures - 1) clock = new Date(clock.getTime() + 3 * 60_000);
  }
  const accountBucket = persistedBuckets.get(bucketKey("account", baseUser.email));
  assert.equal(accountBucket?.failures, LOGIN_LIMITS.account.maximumFailures, "the attempt reaching the account limit is reserved");
  assert.equal(accountBucket?.blockedUntil?.getTime(), clock.getTime() + LOGIN_LIMITS.account.blockMs, "the maximum attempt starts the configured block");
  assert.equal(await limiter.beginAttempt(baseUser.email, "192.0.2.15"), false, "the configured threshold blocks further attempts");
  assert.equal(persistedBuckets.get(bucketKey("account", baseUser.email))?.failures, LOGIN_LIMITS.account.maximumFailures + 1, "attempts during an active block remain denied without unbounded counter growth");
  const blockedUntil = accountBucket!.blockedUntil!.getTime();
  clock = new Date(clock.getTime() + 3 * 60_000);
  assert.equal(await limiter.beginAttempt(baseUser.email, "192.0.2.15"), false, "an active block is not bypassed when the original window expires");
  clock = new Date(blockedUntil - 1);
  assert.equal(await limiter.beginAttempt(baseUser.email, "192.0.2.15"), false, "attempts before blocked_until expires remain denied");
  assert.equal(await authenticateCredentials(baseUser.email, "wrong password", limitedDependencies), null, "rate-limited attempts keep the generic failure result");
  assert.equal(await authenticateCredentials("unknown@example.test", "wrong password", limitedDependencies), null, "unknown accounts receive the same generic failure result");
  clock = new Date(blockedUntil);
  assert.equal(await limiter.beginAttempt(baseUser.email, "192.0.2.15"), true, "an attempt at block expiry starts a new window");
  assert.equal(persistedBuckets.get(bucketKey("account", baseUser.email))?.failures, 1, "block expiry resets the account counter even when its old window would otherwise remain");
  assert.deepEqual(await authenticateCredentials(baseUser.email, "correct password", limitedDependencies), {
    id: baseUser.id, name: baseUser.fullName, email: baseUser.email, authVersion: baseUser.authVersion,
  }, "successful login behavior remains unchanged after the block expires");
  assert.equal(persistedBuckets.has(bucketKey("account", baseUser.email)), false, "successful login removes the account bucket");
  assert.equal(persistedBuckets.has(bucketKey("network", "192.0.2.15")), false, "successful login removes the network bucket");

  const windowEmail = "window-user@example.test";
  assert.equal(await limiter.beginAttempt(windowEmail), true);
  assert.equal(await limiter.beginAttempt(windowEmail), true);
  assert.equal(persistedBuckets.get(bucketKey("account", windowEmail))?.failures, 2);
  clock = new Date(clock.getTime() + LOGIN_LIMITS.account.windowMs + 1);
  assert.equal(await limiter.beginAttempt(windowEmail), true, "an expired attempt window allows a new reservation");
  assert.equal(persistedBuckets.get(bucketKey("account", windowEmail))?.failures, 1, "an expired window resets the attempt counter");

  const concurrentEmail = "concurrent-user@example.test";
  const concurrentAttempts = await Promise.all(Array.from({ length: LOGIN_LIMITS.account.maximumFailures + 5 }, () => limiter.beginAttempt(concurrentEmail)));
  assert.equal(concurrentAttempts.filter(Boolean).length, LOGIN_LIMITS.account.maximumFailures, "atomic reservations admit only the threshold number of concurrent attempts");
  assert.equal(persistedBuckets.get(bucketKey("account", concurrentEmail))?.failures, LOGIN_LIMITS.account.maximumFailures + 1);
  assert.equal(await limiter.beginAttempt(concurrentEmail), false, "concurrent threshold attempts leave the bucket blocked");

  for (let attempt = 0; attempt < LOGIN_LIMITS.network.maximumFailures; attempt++) {
    assert.equal(await limiter.beginAttempt(`network-user-${attempt}@example.test`, "198.51.100.9"), true);
  }
  assert.equal(await limiter.beginAttempt("network-over-limit@example.test", "198.51.100.9"), false, "trusted network attempts have an independent shared threshold");
  assert.equal(persistedBuckets.get(bucketKey("network", "198.51.100.9"))?.failures, LOGIN_LIMITS.network.maximumFailures + 1);

  const prismaTestAdapter = prisma as unknown as {
    $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<Array<{ failures: number }>>;
  };
  const originalQueryRaw = prismaTestAdapter.$queryRaw;
  const originalRandom = Math.random;
  let reservationSql = "";
  prismaTestAdapter.$queryRaw = async (query, ...values) => {
    reservationSql = query.reduce((text, part, index) => text + part + (index < values.length ? "?" : ""), "");
    return [{ failures: LOGIN_LIMITS.account.maximumFailures + 1 }];
  };
  Math.random = () => 0.5;
  try {
    const reservedAttempt = await postgresLoginAttemptStore.reserve(
      "test-hash", clock, LOGIN_LIMITS.account.windowMs,
      LOGIN_LIMITS.account.maximumFailures, LOGIN_LIMITS.account.blockMs,
    );
    assert.equal(reservedAttempt, LOGIN_LIMITS.account.maximumFailures + 1);
    assert.match(reservationSql, /ON CONFLICT \("key_hash"\) DO UPDATE/, "the reservation stays in one atomic upsert");
    assert.match(reservationSql, /"blocked_until" > \?/, "active blocks are checked in the atomic SQL update");
    assert.match(reservationSql, /"blocked_until" IS NOT NULL AND "login_attempt_buckets"\."blocked_until" <= \?/, "expired blocks reset the reservation window");
    assert.match(reservationSql, /GREATEST\("login_attempt_buckets"\."failures", \?\)/, "denied attempts do not grow the counter without bound");
  } finally {
    prismaTestAdapter.$queryRaw = originalQueryRaw;
    Math.random = originalRandom;
  }

  const failingLimiter = createLoginRateLimiter({
    reserve: async () => { throw new Error("rate-limit storage unavailable"); },
    clear: async () => undefined,
  }, "test-only-secret", () => clock);
  assert.equal(await authenticateCredentials(baseUser.email, "correct password", { ...deps, rateLimiter: failingLimiter }), null, "rate-limit storage failures fail closed");

  const passwordHash = await hashPassword("a sufficiently long test password");
  assert.match(passwordHash, /^\$argon2id\$/);
  assert.equal(await verifyPassword("a sufficiently long test password", passwordHash), true, "Argon2id password verifies");
  assert.equal(await verifyPassword("another password", passwordHash), false, "wrong password fails hash verification");

  const sessionToken = { userId: baseUser.id, authVersion: 2, authenticatedAt: 1_000 };
  assert.equal(isCurrentSession(sessionToken, { isActive: true, authVersion: 2 }, 2_000, 10_000), true);
  assert.equal(isCurrentSession(sessionToken, { isActive: true, authVersion: 2 }, 11_000, 10_000), false, "expired sessions are rejected");
  assert.equal(isCurrentSession(sessionToken, { isActive: false, authVersion: 2 }, 2_000, 10_000), false, "inactive account sessions are rejected");
  assert.equal(isCurrentSession(sessionToken, { isActive: true, authVersion: 3 }, 2_000, 10_000), false, "authVersion change invalidates a session");

  let logoutOptions: { callbackUrl: string } | undefined;
  await logoutFromApplication(async (options) => {
    logoutOptions = options;
  });
  assert.deepEqual(logoutOptions, { callbackUrl: "/login" }, "logout clears the NextAuth session and returns to login");
}
