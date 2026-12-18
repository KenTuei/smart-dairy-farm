import assert from "node:assert/strict";
import { AuthHandler } from "../../node_modules/next-auth/core/index.js";
import type { NextAuthOptions } from "next-auth";
import { loginRateLimiter } from "@/backend/auth/login-rate-limit";
import { hashPassword } from "@/backend/auth/password";
import { prisma } from "@/backend/db/prisma";

type TestCookie = {
  name: string;
  value: string;
  options: { httpOnly?: boolean; secure?: boolean; sameSite?: string; path?: string; maxAge?: number };
};

function cookieHeader(cookies: Map<string, string>) {
  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

function rememberCookies(jar: Map<string, string>, cookies: TestCookie[] = []) {
  for (const cookie of cookies) {
    if (cookie.options.maxAge === 0 || cookie.value === "") jar.delete(cookie.name);
    else jar.set(cookie.name, cookie.value);
  }
}

async function requestAuthEndpoint(
  options: NextAuthOptions,
  path: string,
  input: { method?: "GET" | "POST"; body?: Record<string, unknown>; cookies?: Map<string, string> } = {},
) {
  const method = input.method ?? "GET";
  const headers = new Headers({ host: "farm.test", "x-forwarded-proto": "https" });
  if (input.cookies?.size) headers.set("cookie", cookieHeader(input.cookies));
  if (input.body) headers.set("content-type", "application/json");
  const request = new Request(`https://farm.test/api/auth/${path}`, {
    method,
    headers,
    ...(input.body ? { body: JSON.stringify(input.body) } : {}),
  });
  return AuthHandler({ req: request, options });
}

export async function runNextAuthHttpIntegrationTests() {
  const { authOptions } = await import("@/backend/auth/options");
  const testOptions = authOptions;
  const expectedEmail = "http-owner@example.test";
  const passwordHash = await hashPassword("HTTP test password 93!");
  const accountActive = true;
  let authVersion = 7;
  const testUser = {
    id: "dcefb1ad-741a-4f8b-9a34-50985cc77791",
    fullName: "HTTP Test Owner",
    email: expectedEmail,
    passwordHash,
    isActive: true,
    authVersion,
  };

  const userDelegate = prisma.user as unknown as {
    findMany: typeof prisma.user.findMany;
    findUnique: typeof prisma.user.findUnique;
  };
  const originalFindMany = userDelegate.findMany;
  const originalFindUnique = userDelegate.findUnique;
  const originalBeginAttempt = loginRateLimiter.beginAttempt;
  const originalRecordSuccess = loginRateLimiter.recordSuccess;

  userDelegate.findMany = (async (args: { where?: { email?: { equals?: string } } }) => {
    return accountActive && args.where?.email?.equals === expectedEmail ? [testUser] : [];
  }) as unknown as typeof prisma.user.findMany;
  userDelegate.findUnique = (async () => ({ isActive: accountActive, authVersion })) as unknown as typeof prisma.user.findUnique;
  loginRateLimiter.beginAttempt = async () => true;
  loginRateLimiter.recordSuccess = async () => undefined;

  try {
    const csrfResponse = await requestAuthEndpoint(testOptions, "csrf");
    const csrfToken = (csrfResponse.body as { csrfToken: string }).csrfToken;
    assert.equal(typeof csrfToken, "string");
    assert.ok(csrfToken.length >= 32, "NextAuth issues a CSRF token through its HTTP endpoint");

    const csrfCookieName = "__Host-next-auth.csrf-token";
    const csrfCookie = (csrfResponse.cookies as TestCookie[]).find((cookie) => cookie.name === csrfCookieName);
    assert.ok(csrfCookie, "production CSRF cookie is issued");
    assert.equal(csrfCookie.options.httpOnly, true);
    assert.equal(csrfCookie.options.secure, true);
    assert.equal(csrfCookie.options.sameSite, "lax");
    assert.equal(csrfCookie.options.path, "/");

    const csrfJar = new Map<string, string>();
    rememberCookies(csrfJar, csrfResponse.cookies as TestCookie[]);

    const forgedLogin = await requestAuthEndpoint(testOptions, "callback/credentials", {
      method: "POST",
      body: { email: expectedEmail, password: "HTTP test password 93!", csrfToken: "forged", callbackUrl: "https://farm.test/dashboard", json: "true" },
    });
    assert.equal(forgedLogin.redirect?.includes("csrf=true"), true, "credentials POST without the CSRF cookie is rejected");
    assert.equal((forgedLogin.cookies as TestCookie[]).some((cookie) => cookie.name === "__Secure-next-auth.session-token"), false,
      "CSRF rejection does not issue a session cookie");

    const wrongPassword = await requestAuthEndpoint(testOptions, "callback/credentials", {
      method: "POST",
      cookies: csrfJar,
      body: { email: expectedEmail, password: "wrong password", csrfToken, callbackUrl: "https://farm.test/dashboard", json: "true" },
    });
    const unknownAccount = await requestAuthEndpoint(testOptions, "callback/credentials", {
      method: "POST",
      cookies: csrfJar,
      body: { email: "unknown@example.test", password: "wrong password", csrfToken, callbackUrl: "https://farm.test/dashboard", json: "true" },
    });
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownAccount.status, wrongPassword.status);
    assert.equal(wrongPassword.redirect?.includes("CredentialsSignin"), true);
    assert.equal(unknownAccount.redirect?.includes("CredentialsSignin"), true);

    const login = await requestAuthEndpoint(testOptions, "callback/credentials", {
      method: "POST",
      cookies: csrfJar,
      body: { email: expectedEmail, password: "HTTP test password 93!", csrfToken, callbackUrl: "https://farm.test/dashboard", json: "true" },
    });
    assert.equal(login.redirect, "https://farm.test/dashboard", "valid HTTP login uses the configured redirect");
    const sessionCookieName = "__Secure-next-auth.session-token";
    const sessionCookie = (login.cookies as TestCookie[]).find((cookie) => cookie.name === sessionCookieName);
    assert.ok(sessionCookie, "valid credentials login sets the production session cookie");
    assert.equal(sessionCookie.options.httpOnly, true);
    assert.equal(sessionCookie.options.secure, true);
    assert.equal(sessionCookie.options.sameSite, "lax");
    assert.equal(sessionCookie.options.path, "/");

    const authenticatedJar = new Map(csrfJar);
    rememberCookies(authenticatedJar, login.cookies as TestCookie[]);
    const session = await requestAuthEndpoint(testOptions, "session", { cookies: authenticatedJar });
    const sessionBody = session.body as { user?: Record<string, unknown> };
    assert.equal(sessionBody.user?.id, testUser.id, "the HTTP session endpoint returns the authenticated server identity");
    assert.equal(sessionBody.user?.email, expectedEmail);
    assert.equal("authVersion" in (sessionBody.user ?? {}), false, "internal revocation metadata stays out of the client session");
    assert.equal("passwordHash" in (sessionBody.user ?? {}), false, "password hashes never enter the client session");

    const revokedJar = new Map(authenticatedJar);
    authVersion += 1;
    const revokedSession = await requestAuthEndpoint(testOptions, "session", { cookies: revokedJar });
    const clearingCookie = (revokedSession.cookies as TestCookie[]).find((cookie) => cookie.name === sessionCookieName);
    assert.ok(clearingCookie, "NextAuth clears a session whose authVersion was revoked");
    assert.equal(clearingCookie.options.maxAge, 0);
    assert.equal((revokedSession.body as { user?: { id?: string } }).user?.id, undefined,
      "the revoked session endpoint exposes no authenticated user");

    const logout = await requestAuthEndpoint(testOptions, "signout", {
      method: "POST",
      cookies: authenticatedJar,
      body: { csrfToken, callbackUrl: "https://farm.test/login", json: "true" },
    });
    assert.equal(logout.redirect, "https://farm.test/login", "HTTP logout returns to login");
    const logoutCookie = (logout.cookies as TestCookie[]).find((cookie) => cookie.name === sessionCookieName);
    assert.ok(logoutCookie, "HTTP logout clears the session cookie");
    assert.equal(logoutCookie.options.maxAge, 0);
  } finally {
    userDelegate.findMany = originalFindMany;
    userDelegate.findUnique = originalFindUnique;
    loginRateLimiter.beginAttempt = originalBeginAttempt;
    loginRateLimiter.recordSuccess = originalRecordSuccess;
  }
}
