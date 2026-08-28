"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner } from "@/components/ui";

const TYPES = [
  { id: "MCQ", label: "Multiple choice" },
  { id: "MULTI", label: "Select all" },
  { id: "TF", label: "True / false" },
  { id: "SHORT", label: "Short answer" },
  { id: "LONG", label: "Extended answer" },
  { id: "CLOZE", label: "Fill the blank" },
] as const;

const MODES = [
  { id: "PRACTICE", label: "Practice", hint: "Mixed difficulty, no clock" },
  { id: "EXAM", label: "Exam", hint: "Full coverage, timed, written answers" },
  { id: "ADAPTIVE", label: "Diagnostic", hint: "Spread across every topic" },
  { id: "WEAK_AREAS", label: "Weak areas", hint: "Only what you keep missing" },
] as const;

export function GenerateQuizPanel({
  noteId,
  quizzes,
  enabled,
}: {
  noteId: string;
  quizzes: { id: string; title: string; mode: string; questionCount: number; lastScore: number | null }[];
  enabled: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<(typeof MODES)[number]["id"]>("PRACTICE");
  const [count, setCount] = useState(12);
  const [difficulty, setDifficulty] = useState("mixed");
  const [types, setTypes] = useState<string[]>(["MCQ", "TF", "SHORT"]);
  const [timed, setTimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleType(id: string) {
    setTypes((current) =>
      current.includes(id) ? current.filter((t) => t !== id) : [...current, id],
    );
  }

  async function generate() {
    if (!types.length) {
      setError("Pick at least one question type.");
      return;
    }
    setBusy(true);
    setError(null);

    const response = await fetch("/api/quizzes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        noteId,
        count,
        difficulty,
        mode,
        types,
        timeLimitMinutes: timed || mode === "EXAM" ? Math.max(10, count * 2) : null,
      }),
    });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(data.error);
      return;
    }
    router.push(`/app/quiz/${data.quiz.id}`);
  }

  return (
    <div className="card p-5">
      <h3 className="font-display text-[17px]">Test yourself</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-soft">
        Every question is grounded in a passage of your notes, and every wrong answer comes with an
        explanation of why it was tempting.
      </p>

      {error && (
        <div className="mt-3">
          <Notice tone="error" onDismiss={() => setError(null)}>
            {error}
          </Notice>
        </div>
      )}

      <div className="mt-4 space-y-3.5">
        <div className="grid grid-cols-2 gap-1.5">
          {MODES.map((option) => (
            <button
              key={option.id}
              onClick={() => setMode(option.id)}
              className="rounded-[3px] border px-2.5 py-2 text-left transition-colors"
              style={{
                borderColor: mode === option.id ? "var(--accent)" : "var(--rule)",
                background: mode === option.id ? "var(--accent-soft)" : "transparent",
              }}
            >
              <div className="text-[13px] font-semibold">{option.label}</div>
              <div className="text-[11px] leading-snug text-faint">{option.hint}</div>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <label className="label mb-0 shrink-0" htmlFor="q-count">
            Questions
          </label>
          <input
            id="q-count"
            type="range"
            min={5}
            max={40}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="flex-1 accent-[var(--accent)]"
          />
          <span className="w-8 text-right font-mono text-[13px]">{count}</span>
        </div>

        <div>
          <span className="label">Question types</span>
          <div className="flex flex-wrap gap-1.5">
            {TYPES.map((type) => (
              <button
                key={type.id}
                onClick={() => toggleType(type.id)}
                className="chip transition-colors"
                style={
                  types.includes(type.id)
                    ? { background: "var(--ink)", color: "var(--paper)", borderColor: "var(--ink)" }
                    : undefined
                }
              >
                {type.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <select
            className="field flex-1 text-[13.5px]"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="mixed">Mixed difficulty</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </select>
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-[13px] text-soft">
            <input
              type="checkbox"
              checked={timed || mode === "EXAM"}
              disabled={mode === "EXAM"}
              onChange={(e) => setTimed(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Timed
          </label>
        </div>

        <button onClick={generate} disabled={busy || !enabled} className="btn btn-primary w-full py-2.5">
          {busy ? <Spinner /> : null}
          {busy ? "Writing questions…" : "Generate test"}
        </button>
        {!enabled && <p className="text-xs text-faint">Add ANTHROPIC_API_KEY to enable this.</p>}
      </div>

      {quizzes.length > 0 && (
        <div className="mt-4 space-y-1.5 border-t border-rule pt-4">
          {quizzes.map((quiz) => (
            <Link
              key={quiz.id}
              href={`/app/quiz/${quiz.id}`}
              className="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-2 transition-colors hover:bg-sunken"
            >
              <span className="truncate text-[13.5px]">{quiz.title}</span>
              <span className="shrink-0 font-mono text-[11px]">
                {quiz.lastScore !== null ? (
                  <span
                    style={{
                      color:
                        quiz.lastScore >= 80
                          ? "var(--teal)"
                          : quiz.lastScore >= 60
                            ? "var(--gold)"
                            : "var(--accent)",
                    }}
                  >
                    {quiz.lastScore}%
                  </span>
                ) : (
                  <span className="text-faint">{quiz.questionCount}q</span>
                )}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
