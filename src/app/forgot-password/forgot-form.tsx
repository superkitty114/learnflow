"use client";

import { useState } from "react";
import { Notice, Spinner } from "@/components/ui";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const response = await fetch("/api/auth/forgot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json();
    setSent(data.message ?? "If that address has an account, a reset link is on its way.");
    setBusy(false);
  }

  if (sent) return <Notice tone="success">{sent}</Notice>;

  return (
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
        />
      </div>
      <button disabled={busy} className="btn btn-primary w-full py-2.5">
        {busy ? <Spinner /> : null}
        Send reset link
      </button>
    </form>
  );
}
