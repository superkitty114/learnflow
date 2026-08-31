"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Notice, Spinner } from "@/components/ui";

type State = { status: "idle" | "working" | "done" | "error"; message: string };

export function VerifyPanel({ token }: { token: string | null }) {
  const [state, setState] = useState<State>({
    status: token ? "working" : "idle",
    message: "",
  });
  const [email, setEmail] = useState("");
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    (async () => {
      const response = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await response.json();
      if (cancelled) return;
      setState(
        response.ok
          ? { status: "done", message: data.email }
          : { status: "error", message: data.error ?? "That link didn't work." },
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [token]);

  async function resend(event: React.FormEvent) {
    event.preventDefault();
    await fetch("/api/auth/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setResent(true);
  }

  if (state.status === "working") {
    return (
      <div className="flex items-center gap-3 text-soft">
        <Spinner /> Checking your link…
      </div>
    );
  }

  if (state.status === "done") {
    return (
      <div className="space-y-5">
        <Notice tone="success">
          <strong className="font-semibold">You're confirmed.</strong>
          <div className="mt-1 text-soft">{state.message} is ready to go.</div>
        </Notice>
        <Link href="/login" className="btn btn-primary w-full py-2.5">
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {state.status === "error" && <Notice tone="error">{state.message}</Notice>}

      {resent ? (
        <Notice tone="success">If that address needs confirming, a new link is on its way.</Notice>
      ) : (
        <form onSubmit={resend} className="space-y-3">
          <div>
            <label className="label" htmlFor="email">
              Send a new link
            </label>
            <input
              id="email"
              type="email"
              required
              className="field"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@university.edu"
            />
          </div>
          <button className="btn btn-ghost w-full py-2.5">Resend confirmation email</button>
        </form>
      )}

      <p className="text-sm text-soft">
        Already confirmed?{" "}
        <Link href="/login" className="link-underline font-semibold text-ink">
          Sign in
        </Link>
      </p>
    </div>
  );
}
