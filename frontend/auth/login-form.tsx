"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";

export function LoginForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);

    const formData = new FormData(event.currentTarget);
    try {
      const result = await signIn("credentials", {
        email: formData.get("email"),
        password: formData.get("password"),
        callbackUrl: "/dashboard",
        redirect: false,
      });

      if (!result || result.error || !result.ok) {
        setError("Email or password is incorrect, or this account is inactive.");
        return;
      }

      window.location.assign(result.url ?? "/dashboard");
    } catch {
      setError("Sign in is temporarily unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground" htmlFor="email">
          Email address
        </label>
        <input
          autoComplete="username"
          className="w-full rounded-lg border border-border bg-white px-3.5 py-3 text-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15"
          id="email"
          name="email"
          required
          type="email"
          maxLength={254}
        />
      </div>
      <div>
        <label className="mb-1.5 block text-sm font-medium text-foreground" htmlFor="password">
          Password
        </label>
        <input
          autoComplete="current-password"
          className="w-full rounded-lg border border-border bg-white px-3.5 py-3 text-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15"
          id="password"
          name="password"
          required
          type="password"
          maxLength={1024}
        />
      </div>
      {error ? (
        <p aria-live="polite" className="rounded-lg bg-red-50 px-3.5 py-3 text-sm text-red-800">
          {error}
        </p>
      ) : null}
      <button
        className="w-full rounded-lg bg-forest px-4 py-3 text-sm font-semibold text-white transition hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-60"
        disabled={pending}
        type="submit"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
