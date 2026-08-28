"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { Notice, Spinner } from "@/components/ui";
import { OAuthButtons } from "@/components/oauth-buttons";

export function LoginForm({ google, apple }: { google: boolean; apple: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setUnverified(false);

    const result = await signIn("credentials", { email, password, redirect: false });

    if (result?.error) {
      // `code` distinguishes an unconfirmed address from a bad password.
      if (result.code === "email_not_verified") {
        setUnverified(true);
        setError("Confirm your email address before signing in.");
      } else {
        setError("That email and password don't match an account.");
      }
      setBusy(false);
      return;
    }

    router.push(params.get("callbackUrl") ?? "/app");
    router.refresh();
  }

  async function resend() {
    await fetch("/api/auth/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setResent(true);
  }

  return (
    <div className="space-y-5">
      {error && (
        <Notice tone="error">
          <div>{error}</div>
          {unverified && !resent && (
            <button onClick={resend} className="link-underline mt-1.5 font-semibold text-ink">
              Send me a new confirmation link
            </button>
          )}
          {resent && <div className="mt-1.5 text-soft">Sent — check your inbox.</div>}
        </Notice>
      )}

      <OAuthButtons google={google} apple={apple} />

      {(google || apple) && (
        <div className="flex items-center gap-3 text-xs text-faint">
          <div className="h-px flex-1 bg-rule" />
          <span className="font-mono tracking-widest">OR</span>
          <div className="h-px flex-1 bg-rule" />
        </div>
      )}

      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            className="field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@university.edu"
          />
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label className="label" htmlFor="password">
              Password
            </label>
            <Link href="/forgot-password" className="mb-1.5 text-xs text-faint hover:text-accent">
              Forgot?
            </Link>
          </div>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            className="field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <button type="submit" disabled={busy} className="btn btn-primary w-full py-2.5">
          {busy ? <Spinner /> : null}
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
