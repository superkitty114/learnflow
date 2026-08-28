"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner } from "@/components/ui";

export function ResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!token) {
    return (
      <Notice tone="error">
        This page needs a reset link.{" "}
        <Link href="/forgot-password" className="link-underline font-semibold text-ink">
          Request a new one
        </Link>
        .
      </Notice>
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError("Those passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);

    const response = await fetch("/api/auth/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const data = await response.json();

    if (!response.ok) {
      setError(Array.isArray(data.detail) ? data.detail.join(" · ") : data.error);
      setBusy(false);
      return;
    }
    setDone(true);
    setTimeout(() => router.push("/login"), 1600);
  }

  if (done) {
    return (
      <Notice tone="success">
        Password updated. Taking you to sign in…
      </Notice>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <div>
        <label className="label" htmlFor="password">
          New password
        </label>
        <input
          id="password"
          type="password"
          required
          autoComplete="new-password"
          className="field"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 10 characters"
        />
      </div>
      <div>
        <label className="label" htmlFor="confirm">
          Confirm new password
        </label>
        <input
          id="confirm"
          type="password"
          required
          autoComplete="new-password"
          className="field"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      <button disabled={busy} className="btn btn-primary w-full py-2.5">
        {busy ? <Spinner /> : null}
        Update password
      </button>
    </form>
  );
}
