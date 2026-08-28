"use client";

import { useState } from "react";
import { Notice, Spinner } from "@/components/ui";
import { OAuthButtons } from "@/components/oauth-buttons";

export function SignupForm({ google, apple }: { google: boolean; apple: boolean }) {
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const strength = scorePassword(form.password);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      }),
    });
    const data = await response.json();

    if (!response.ok) {
      setError(Array.isArray(data.detail) ? data.detail.join(" · ") : data.error);
      setBusy(false);
      return;
    }
    setSent(data.message);
    setBusy(false);
  }

  if (sent) {
    return (
      <div className="space-y-5">
        <Notice tone="success">
          <strong className="font-semibold">Check your inbox.</strong>
          <div className="mt-1 text-soft">{sent}</div>
        </Notice>
        <p className="text-sm text-soft">
          The link expires in 24 hours. Nothing arrived? Check spam, then{" "}
          <button
            className="link-underline font-semibold text-ink"
            onClick={() =>
              fetch("/api/auth/resend", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: form.email }),
              })
            }
          >
            send it again
          </button>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <Notice tone="error">{error}</Notice>}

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
          <label className="label" htmlFor="name">
            Name
          </label>
          <input
            id="name"
            required
            autoComplete="name"
            className="field"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Alex Moreno"
          />
        </div>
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
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="you@university.edu"
          />
        </div>
        <div>
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="new-password"
            className="field"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="At least 10 characters"
          />
          <div className="mt-2 flex items-center gap-2">
            <div className="flex flex-1 gap-1">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[3px] flex-1 rounded-full transition-colors"
                  style={{
                    background:
                      i < strength.score
                        ? strength.score < 3
                          ? "var(--gold)"
                          : "var(--teal)"
                        : "var(--rule)",
                  }}
                />
              ))}
            </div>
            <span className="font-mono text-[10px] uppercase tracking-wider text-faint">
              {strength.label}
            </span>
          </div>
        </div>

        <button type="submit" disabled={busy} className="btn btn-primary w-full py-2.5">
          {busy ? <Spinner /> : null}
          {busy ? "Creating…" : "Create account"}
        </button>
        <p className="text-xs leading-relaxed text-faint">
          We'll email you a confirmation link. Your notes, recordings and files stay private to your
          account.
        </p>
      </form>
    </div>
  );
}

function scorePassword(password: string) {
  let score = 0;
  if (password.length >= 10) score += 1;
  if (password.length >= 14) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/\d/.test(password) && /[^a-zA-Z0-9]/.test(password)) score += 1;
  const labels = ["too short", "weak", "fair", "good", "strong"];
  return { score, label: password ? labels[score] : "" };
}
