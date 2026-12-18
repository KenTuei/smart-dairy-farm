"use client";

import { signOut } from "next-auth/react";

type LogoutFunction = (options: { callbackUrl: string }) => Promise<unknown>;

export function logoutFromApplication(signOutClient: LogoutFunction = signOut) {
  return signOutClient({ callbackUrl: "/login" });
}

export function LogoutButton() {
  return (
    <button
      className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium text-forest-dark hover:bg-sage-light"
      onClick={() => void logoutFromApplication()}
      type="button"
    >
      Sign out
    </button>
  );
}
