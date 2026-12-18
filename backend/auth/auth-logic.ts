import type { LoginRateLimiter } from "@/backend/auth/login-rate-limit";

export type CredentialUser = {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
  authVersion: number;
};

export type AuthenticatedIdentity = {
  id: string;
  name: string;
  email: string;
  authVersion: number;
};

export async function authenticateCredentials(
  emailInput: unknown,
  passwordInput: unknown,
  dependencies: {
    findByEmail(email: string): Promise<CredentialUser | null>;
    verifyPassword(password: string, hash: string): Promise<boolean>;
    getDummyHash(): Promise<string>;
    rateLimiter?: LoginRateLimiter;
    networkAddress?: string;
  },
): Promise<AuthenticatedIdentity | null> {
  if (
    typeof emailInput !== "string" ||
    typeof passwordInput !== "string" ||
    emailInput.length > 254 ||
    passwordInput.length === 0 ||
    passwordInput.length > 1024
  ) {
    return null;
  }

  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

  try {
    if (dependencies.rateLimiter && !(await dependencies.rateLimiter.beginAttempt(email, dependencies.networkAddress))) {
      const dummyHash = await dependencies.getDummyHash();
      await dependencies.verifyPassword(passwordInput, dummyHash);
      return null;
    }

    const user = await dependencies.findByEmail(email);
    const hash = user?.isActive ? user.passwordHash : await dependencies.getDummyHash();
    const passwordMatches = await dependencies.verifyPassword(passwordInput, hash);

    if (!user?.isActive || !passwordMatches) {
      return null;
    }

    await dependencies.rateLimiter?.recordSuccess(email, dependencies.networkAddress);

    return {
      id: user.id,
      name: user.fullName,
      email: user.email,
      authVersion: user.authVersion,
    };
  } catch {
    // Rate-limit storage failures reject login rather than bypassing the protection.
    return null;
  }
}

export function isCurrentSession(
  token: { userId?: unknown; authVersion?: unknown; authenticatedAt?: unknown },
  user: { isActive: boolean; authVersion: number } | null,
  now = Date.now(),
  maximumAgeMs = 8 * 60 * 60 * 1000,
): boolean {
  return Boolean(
    typeof token.userId === "string" &&
      typeof token.authVersion === "number" &&
      typeof token.authenticatedAt === "number" &&
      now >= token.authenticatedAt &&
      now - token.authenticatedAt < maximumAgeMs &&
      user?.isActive &&
      user.authVersion === token.authVersion,
  );
}
