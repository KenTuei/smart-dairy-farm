import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { prisma } from "@/backend/db/prisma";

export const LOGIN_LIMITS = {
  account: { maximumFailures: 5, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
  network: { maximumFailures: 20, windowMs: 15 * 60_000, blockMs: 15 * 60_000 },
} as const;

export type LoginAttemptStore = {
  reserve(key: string, now: Date, windowMs: number, maximumAttempts: number, blockMs: number): Promise<number>;
  clear(keys: string[]): Promise<void>;
};

export type LoginRateLimiter = {
  beginAttempt(email: string, networkAddress?: string): Promise<boolean>;
  recordSuccess(email: string, networkAddress?: string): Promise<void>;
};

export function createLoginRateLimiter(store: LoginAttemptStore, secret: string, now = () => new Date()): LoginRateLimiter {
  const keysFor = (email: string, networkAddress?: string) => {
    if (!secret) throw new Error("Login rate-limit key secret is not configured.");
    const identities = [`account:${email.trim().toLowerCase()}`];
    if (networkAddress && isIP(networkAddress)) identities.push(`network:${networkAddress}`);
    return identities.map((identity) => createHmac("sha256", secret).update(identity).digest("hex"));
  };

  return {
    async beginAttempt(email, networkAddress) {
      const current = now();
      const keys = keysFor(email, networkAddress);
      const reservations = await Promise.all(keys.map((key, index) => {
        const policy = index === 0 ? LOGIN_LIMITS.account : LOGIN_LIMITS.network;
        return store.reserve(key, current, policy.windowMs, policy.maximumFailures, policy.blockMs);
      }));
      return reservations.every((attemptNumber, index) => {
        const policy = index === 0 ? LOGIN_LIMITS.account : LOGIN_LIMITS.network;
        return attemptNumber <= policy.maximumFailures;
      });
    },
    async recordSuccess(email, networkAddress) {
      await store.clear(keysFor(email, networkAddress));
    },
  };
}

export const postgresLoginAttemptStore: LoginAttemptStore = {
  async reserve(key, now, windowMs, maximumAttempts, blockMs) {
    if (Math.random() < 0.01) {
      void prisma.loginAttemptBucket.deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 24 * 60 * 60_000) } } }).catch(() => undefined);
    }
    const cutoff = new Date(now.getTime() - windowMs);
    const blockedUntil = new Date(now.getTime() + blockMs);
    const blockedAttemptCount = maximumAttempts + 1;
    const rows = await prisma.$queryRaw<Array<{ failures: number }>>`
      INSERT INTO "login_attempt_buckets" ("key_hash", "failures", "window_started_at", "blocked_until", "updated_at")
      VALUES (${key}, 1, ${now}, NULL, ${now})
      ON CONFLICT ("key_hash") DO UPDATE SET
        "failures" = CASE
          WHEN "login_attempt_buckets"."blocked_until" > ${now} THEN GREATEST("login_attempt_buckets"."failures", ${blockedAttemptCount})
          WHEN "login_attempt_buckets"."blocked_until" IS NOT NULL AND "login_attempt_buckets"."blocked_until" <= ${now} THEN 1
          WHEN "login_attempt_buckets"."window_started_at" <= ${cutoff} THEN 1
          ELSE "login_attempt_buckets"."failures" + 1
        END,
        "window_started_at" = CASE
          WHEN "login_attempt_buckets"."blocked_until" > ${now} THEN "login_attempt_buckets"."window_started_at"
          WHEN "login_attempt_buckets"."blocked_until" IS NOT NULL AND "login_attempt_buckets"."blocked_until" <= ${now} THEN ${now}
          WHEN "login_attempt_buckets"."window_started_at" <= ${cutoff} THEN ${now}
          ELSE "login_attempt_buckets"."window_started_at"
        END,
        "blocked_until" = CASE
          WHEN "login_attempt_buckets"."blocked_until" > ${now} THEN "login_attempt_buckets"."blocked_until"
          WHEN "login_attempt_buckets"."blocked_until" IS NOT NULL AND "login_attempt_buckets"."blocked_until" <= ${now} THEN NULL
          WHEN "login_attempt_buckets"."window_started_at" <= ${cutoff} THEN NULL
          WHEN "login_attempt_buckets"."failures" + 1 >= ${maximumAttempts} THEN ${blockedUntil}
          ELSE "login_attempt_buckets"."blocked_until"
        END,
        "updated_at" = ${now}
      RETURNING "failures"
    `;
    return rows[0]?.failures ?? maximumAttempts + 1;
  },
  async clear(keys) {
    await prisma.loginAttemptBucket.deleteMany({ where: { keyHash: { in: keys } } });
  },
};

export const loginRateLimiter = createLoginRateLimiter(postgresLoginAttemptStore, process.env.NEXTAUTH_SECRET ?? "");

/** Trust x-real-ip only when the deployment proxy overwrites it before forwarding requests. */
export function trustedNetworkAddress(headers: Record<string, string | string[] | undefined> = {}): string | undefined {
  if (process.env.AUTH_TRUST_PROXY_IPS !== "true") return undefined;
  const value = headers["x-real-ip"];
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate && isIP(candidate.trim()) ? candidate.trim() : undefined;
}
