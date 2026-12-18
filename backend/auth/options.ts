import "server-only";
import { randomUUID } from "node:crypto";
import CredentialsProvider from "next-auth/providers/credentials";
import type { NextAuthOptions } from "next-auth";
import { prisma } from "@/backend/db/prisma";
import { authenticateCredentials, isCurrentSession } from "@/backend/auth/auth-logic";
import { loginRateLimiter, trustedNetworkAddress } from "@/backend/auth/login-rate-limit";
import { hashPassword, verifyPassword } from "@/backend/auth/password";

const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
let dummyHashPromise: Promise<string> | undefined;

function getDummyPasswordHash() {
  dummyHashPromise ??= hashPassword(randomUUID());
  return dummyHashPromise;
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  useSecureCookies: process.env.NODE_ENV === "production",
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS },
  jwt: { maxAge: SESSION_MAX_AGE_SECONDS },
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === "production"
          ? "__Secure-next-auth.session-token"
          : "next-auth.session-token",
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: process.env.NODE_ENV === "production",
      },
    },
  },
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        return authenticateCredentials(credentials?.email, credentials?.password, {
          findByEmail: async (email) => {
            const matches = await prisma.user.findMany({
              where: { email: { equals: email, mode: "insensitive" } },
              take: 2,
              select: {
                id: true,
                fullName: true,
                email: true,
                passwordHash: true,
                isActive: true,
                authVersion: true,
              },
            });
            return matches.length === 1 ? matches[0] : null;
          },
          verifyPassword,
          getDummyHash: getDummyPasswordHash,
          rateLimiter: loginRateLimiter,
          networkAddress: trustedNetworkAddress(request.headers),
        });
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        const identity = user as typeof user & { authVersion?: number };
        token.userId = identity.id;
        token.authVersion = identity.authVersion;
        token.authenticatedAt = Date.now();
        return token;
      }

      if (typeof token.userId !== "string") {
        throw new Error("Session is no longer valid.");
      }
      const currentUser = await prisma.user.findUnique({
        where: { id: token.userId },
        select: { isActive: true, authVersion: true },
      });
      if (!isCurrentSession(token, currentUser)) {
        // NextAuth v4 does not support a null JWT callback result. Throwing in
        // the session-refresh flow makes its handler clear the invalid cookie.
        throw new Error("Session is no longer valid.");
      }
      return token;
    },
    async session({ session, token }) {
      if (typeof token.userId === "string" && session.user) {
        session.user.id = token.userId;
      }
      return session;
    },
  },
  pages: { signIn: "/login" },
};
