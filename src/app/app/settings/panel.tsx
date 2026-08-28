"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Notice, Spinner, Stat, ProgressBar } from "@/components/ui";

export function SettingsPanel({
  user,
  stats,
  setup,
}: {
  user: {
    name: string;
    email: string;
    timezone: string;
    plan: string;
    xp: number;
    level: { level: number; into: number; needed: number; progress: number };
    streak: number;
    studyMinutes: number;
    memberSince: string;
    hasPassword: boolean;
    providers: string[];
  };
  stats: { notes: number; cards: number; attempts: number; videos: number; files: number; bytes: number };
  setup: {
    ai: boolean;
    transcription: string | null;
    video: boolean;
    email: boolean;
    google: boolean;
    apple: boolean;
  };
}) {
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [timezone, setTimezone] = useState(user.timezone);
  const [saved, setSaved] = useState(false);
  const [passwords, setPasswords] = useState({ current: "", next: "" });
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");

  async function saveProfile() {
    setBusy(true);
    const response = await fetch("/api/account", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, timezone }),
    });
    setBusy(false);
    if (response.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
      router.refresh();
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const response = await fetch("/api/account", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(passwords),
    });
    const data = await response.json();
    setBusy(false);
    setMessage(
      response.ok
        ? { tone: "success", text: "Password updated." }
        : { tone: "error", text: Array.isArray(data.detail) ? data.detail.join(" · ") : data.error },
    );
    if (response.ok) setPasswords({ current: "", next: "" });
  }

  async function deleteAccount() {
    const response = await fetch(`/api/account?confirm=${encodeURIComponent(deleteConfirm)}`, {
      method: "DELETE",
    });
    if (response.ok) signOut({ callbackUrl: "/" });
    else setMessage({ tone: "error", text: (await response.json()).error });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-7">
      <header>
        <p className="eyebrow">Your account</p>
        <h1 className="mt-1.5 text-[2rem]">Settings</h1>
      </header>

      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      <section className="space-y-3">
        <h2 className="text-lg">Progress</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Level" value={user.level.level} hint={`${user.xp} XP total`} />
          <Stat label="Streak" value={`${user.streak}d`} />
          <Stat label="Studied" value={`${Math.round(user.studyMinutes / 60)}h`} />
          <Stat label="Quizzes" value={stats.attempts} />
        </div>
        <div className="card px-4 py-3.5">
          <div className="mb-2 flex items-baseline justify-between text-[13px]">
            <span>Level {user.level.level}</span>
            <span className="font-mono text-[11px] text-faint">
              {user.level.into}/{user.level.needed} to level {user.level.level + 1}
            </span>
          </div>
          <ProgressBar value={user.level.progress * 100} tone="teal" />
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="text-lg">Profile</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">
              Name
            </label>
            <input id="name" className="field" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="tz">
              Timezone
            </label>
            <input
              id="tz"
              className="field"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Europe/London"
            />
            <p className="mt-1 text-[11.5px] text-faint">
              Decides when your study streak rolls over.
            </p>
          </div>
        </div>
        <div>
          <label className="label">Email</label>
          <input className="field" value={user.email} disabled />
        </div>
        <div className="flex items-center gap-3">
          <button onClick={saveProfile} disabled={busy} className="btn btn-primary">
            {busy ? <Spinner /> : null} Save
          </button>
          {saved && <span className="text-[13px]" style={{ color: "var(--teal)" }}>Saved</span>}
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <h2 className="text-lg">Sign-in</h2>
        <div className="flex flex-wrap gap-1.5">
          {user.hasPassword && <span className="chip">email and password</span>}
          {user.providers.map((provider) => (
            <span key={provider} className="chip">
              {provider}
            </span>
          ))}
        </div>

        {user.hasPassword ? (
          <form onSubmit={changePassword} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <div>
              <label className="label" htmlFor="current">
                Current password
              </label>
              <input
                id="current"
                type="password"
                required
                autoComplete="current-password"
                className="field"
                value={passwords.current}
                onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="next">
                New password
              </label>
              <input
                id="next"
                type="password"
                required
                autoComplete="new-password"
                className="field"
                value={passwords.next}
                onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
              />
            </div>
            <div className="flex items-end">
              <button disabled={busy} className="btn btn-ghost w-full py-2.5">
                Update
              </button>
            </div>
          </form>
        ) : (
          <p className="text-[13.5px] text-soft">
            You sign in through {user.providers.join(" and ") || "an identity provider"}. To add a
            password, sign out and use “Forgot password”.
          </p>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg">Connected services</h2>
        <p className="text-[13.5px] text-soft">
          These come from your server environment. Each feature stays hidden or explains itself when
          its key is missing.
        </p>
        <div className="divide-y divide-rule">
          <Row label="Claude" detail="Notes, quizzes, flashcards, tutor, storyboards" on={setup.ai} env="ANTHROPIC_API_KEY" />
          <Row
            label="Transcription"
            detail={setup.transcription ? `Using ${setup.transcription}` : "Falls back to in-browser speech recognition"}
            on={Boolean(setup.transcription)}
            env="DEEPGRAM_API_KEY / OPENAI_API_KEY / ASSEMBLYAI_API_KEY"
          />
          <Row label="Higgsfield" detail="Video explainer rendering" on={setup.video} env="HIGGSFIELD_CREDENTIALS" />
          <Row label="Email" detail="Confirmation and reset messages" on={setup.email} env="SMTP_HOST" />
          <Row label="Google sign-in" detail="OAuth" on={setup.google} env="AUTH_GOOGLE_ID" />
          <Row label="Apple sign-in" detail="OAuth" on={setup.apple} env="AUTH_APPLE_ID" />
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="text-lg">Your data</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Notes" value={stats.notes} />
          <Stat label="Cards" value={stats.cards} />
          <Stat label="Videos" value={stats.videos} />
          <Stat label="Files" value={`${(stats.bytes / 1024 / 1024).toFixed(0)}MB`} hint={`${stats.files} files`} />
        </div>
        <p className="text-[13px] text-soft">
          Member since{" "}
          {new Date(user.memberSince).toLocaleDateString("en", {
            day: "numeric",
            month: "long",
            year: "numeric",
          })}
          . Everything here belongs to your account alone.
        </p>
      </section>

      <section className="card space-y-3 border-accent p-5">
        <h2 className="text-lg" style={{ color: "var(--accent)" }}>
          Delete account
        </h2>
        <p className="text-[13.5px] leading-relaxed text-soft">
          This removes your notes, recordings, transcripts, decks, quiz history and videos
          permanently. It cannot be undone.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            className="field flex-1"
            placeholder={`Type ${user.email} to confirm`}
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
          />
          <button
            onClick={deleteAccount}
            disabled={deleteConfirm !== user.email}
            className="btn btn-primary"
          >
            Delete everything
          </button>
        </div>
      </section>
    </div>
  );
}

function Row({ label, detail, on, env }: { label: string; detail: string; on: boolean; env: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div>
        <div className="text-[14px] font-semibold">{label}</div>
        <div className="text-[12.5px] text-soft">{detail}</div>
        {!on && <div className="mt-0.5 font-mono text-[10.5px] text-faint">{env}</div>}
      </div>
      <span
        className="shrink-0 font-mono text-[10px] uppercase tracking-wider"
        style={{ color: on ? "var(--teal)" : "var(--ink-faint)" }}
      >
        {on ? "● connected" : "○ not set"}
      </span>
    </div>
  );
}
