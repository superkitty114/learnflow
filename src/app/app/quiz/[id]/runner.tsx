"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner, ProgressBar } from "@/components/ui";
import { renderMarkdown } from "@/lib/markdown";

type Question = {
  id: string;
  index: number;
  type: string;
  prompt: string;
  options: string[];
  points: number;
  topic: string;
};

type Answer = { selected: number[]; text: string; confidence: number | null };

const CHOICE = new Set(["MCQ", "MULTI", "TF"]);

export function QuizRunner({
  quiz,
  questions,
  history,
}: {
  quiz: {
    id: string;
    title: string;
    instructions: string;
    mode: string;
    timeLimitSec: number | null;
    noteId: string | null;
    noteTitle: string | null;
  };
  questions: Question[];
  history: { id: string; percent: number; submittedAt: string; durationSec: number }[];
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"intro" | "taking" | "grading" | "results">("intro");
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [results, setResults] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const submitted = useRef(false);
  // The countdown effect needs the newest submit without re-subscribing on
  // every answer change, so it reaches it through a ref.
  const submitRef = useRef<() => void>(() => {});

  const question = questions[cursor];
  const answered = Object.values(answers).filter(
    (a) => a.selected.length > 0 || a.text.trim().length > 0,
  ).length;

  // Timed modes count down on the clock the server started.
  useEffect(() => {
    if (phase !== "taking" || remaining === null) return;
    if (remaining <= 0) {
      submitRef.current();
      return;
    }
    const timer = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000);
    return () => clearTimeout(timer);
  }, [phase, remaining]);

  // Keyboard: 1-9 to answer, arrows to move, Enter to advance.
  useEffect(() => {
    if (phase !== "taking" || !question) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (event.key === "ArrowRight" || event.key === "Enter") {
        setCursor((c) => Math.min(questions.length - 1, c + 1));
      } else if (event.key === "ArrowLeft") {
        setCursor((c) => Math.max(0, c - 1));
      } else if (/^[1-9]$/.test(event.key) && CHOICE.has(question.type)) {
        const index = Number(event.key) - 1;
        if (index < question.options.length) choose(question, index);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phase, question, questions.length]);

  async function start() {
    setError(null);
    const response = await fetch(`/api/quizzes/${quiz.id}/attempts`, { method: "POST" });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error);
      return;
    }
    setAttemptId(data.attempt.id);
    setRemaining(data.timeLimitSec ?? null);
    setAnswers(
      Object.fromEntries(
        questions.map((q) => [q.id, { selected: [], text: "", confidence: null } as Answer]),
      ),
    );
    setCursor(0);
    submitted.current = false;
    setPhase("taking");
  }

  function choose(target: Question, optionIndex: number) {
    setAnswers((current) => {
      const existing = current[target.id] ?? { selected: [], text: "", confidence: null };
      const selected =
        target.type === "MULTI"
          ? existing.selected.includes(optionIndex)
            ? existing.selected.filter((i) => i !== optionIndex)
            : [...existing.selected, optionIndex].sort((a, b) => a - b)
          : [optionIndex];
      return { ...current, [target.id]: { ...existing, selected } };
    });
  }

  async function submit() {
    if (submitted.current || !attemptId) return;
    submitted.current = true;
    setPhase("grading");

    const response = await fetch(`/api/quizzes/${quiz.id}/attempts/${attemptId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        answers: questions.map((q) => ({
          questionId: q.id,
          selected: answers[q.id]?.selected ?? [],
          text: answers[q.id]?.text ?? "",
          confidence: answers[q.id]?.confidence ?? null,
        })),
      }),
    });
    const data = await response.json();

    if (!response.ok) {
      setError(data.error);
      setPhase("taking");
      submitted.current = false;
      return;
    }
    setResults(data);
    setPhase("results");
    router.refresh();
  }

  submitRef.current = submit;

  if (phase === "intro") {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <Breadcrumb quiz={quiz} />
        <div className="card p-7">
          <p className="eyebrow">{MODE_LABEL[quiz.mode] ?? quiz.mode}</p>
          <h1 className="mt-2 text-[2rem]">{quiz.title}</h1>
          {quiz.instructions && <p className="mt-3 text-[15px] leading-relaxed text-soft">{quiz.instructions}</p>}

          <div className="mt-6 grid grid-cols-3 gap-3 border-y border-rule py-4">
            <Fact label="Questions" value={questions.length} />
            <Fact label="Marks" value={questions.reduce((sum, q) => sum + q.points, 0)} />
            <Fact
              label="Time"
              value={quiz.timeLimitSec ? `${Math.round(quiz.timeLimitSec / 60)}m` : "Untimed"}
            />
          </div>

          {error && (
            <div className="mt-4">
              <Notice tone="error">{error}</Notice>
            </div>
          )}

          <button onClick={start} className="btn btn-primary mt-6 w-full py-3 text-[15px]">
            {history.length ? "Take it again" : "Begin"}
          </button>
          <p className="mt-3 text-center text-xs text-faint">
            Written answers are graded against a rubric, not keyword matching.
          </p>
        </div>

        {history.length > 0 && (
          <div className="card p-5">
            <div className="eyebrow">Previous attempts</div>
            <div className="mt-3 space-y-2">
              {history.map((attempt) => (
                <div key={attempt.id} className="flex items-center justify-between text-[13.5px]">
                  <span className="text-soft">
                    {new Date(attempt.submittedAt).toLocaleDateString("en", {
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-mono text-[11px] text-faint">
                      {Math.round(attempt.durationSec / 60)}m
                    </span>
                    <span className="font-mono font-semibold" style={{ color: scoreColor(attempt.percent) }}>
                      {attempt.percent}%
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (phase === "grading") {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center gap-3 py-24 text-center">
        <Spinner className="h-6 w-6" />
        <p className="text-soft">Marking your answers…</p>
        <p className="max-w-sm text-[13px] text-faint">
          Written responses are being read against the rubric, which takes a moment.
        </p>
      </div>
    );
  }

  if (phase === "results" && results) {
    return <Results quiz={quiz} results={results} onRetake={start} />;
  }

  // --- Taking -------------------------------------------------------------
  const current = answers[question.id] ?? { selected: [], text: "", confidence: null };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{quiz.title}</div>
          <div className="mt-1.5">
            <ProgressBar value={((cursor + 1) / questions.length) * 100} />
          </div>
        </div>
        {remaining !== null && (
          <div
            className="font-mono text-[17px] tabular-nums"
            style={{ color: remaining < 60 ? "var(--accent)" : "var(--ink)" }}
          >
            {formatClock(remaining)}
          </div>
        )}
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="card p-6 md:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="chip">
              {cursor + 1} of {questions.length}
            </span>
            <span className="chip">{TYPE_LABEL[question.type] ?? question.type}</span>
            <span className="chip">
              {question.points} mark{question.points === 1 ? "" : "s"}
            </span>
          </div>
          <button
            onClick={() =>
              setFlagged((current) => {
                const next = new Set(current);
                if (next.has(question.id)) next.delete(question.id);
                else next.add(question.id);
                return next;
              })
            }
            className="btn btn-quiet"
            title="Flag for review"
          >
            {flagged.has(question.id) ? "⚑ Flagged" : "⚐ Flag"}
          </button>
        </div>

        <h2 className="mt-4 font-display text-[20px] leading-snug">{question.prompt}</h2>

        <div className="mt-5 space-y-2">
          {CHOICE.has(question.type) ? (
            question.options.map((option, index) => {
              const picked = current.selected.includes(index);
              return (
                <button
                  key={index}
                  onClick={() => choose(question, index)}
                  className="flex w-full items-start gap-3 rounded-[3px] border px-3.5 py-3 text-left transition-colors"
                  style={{
                    borderColor: picked ? "var(--accent)" : "var(--rule)",
                    background: picked ? "var(--accent-soft)" : "transparent",
                  }}
                >
                  <span
                    className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border font-mono text-[10px]"
                    style={{
                      borderRadius: question.type === "MULTI" ? "2px" : "50%",
                      borderColor: picked ? "var(--accent)" : "var(--rule)",
                      background: picked ? "var(--accent)" : "transparent",
                      color: picked ? "#fff" : "var(--ink-faint)",
                    }}
                  >
                    {picked ? "✓" : String.fromCharCode(65 + index)}
                  </span>
                  <span className="text-[15px] leading-relaxed">{option}</span>
                </button>
              );
            })
          ) : (
            <textarea
              className="field min-h-[180px] text-[15px] leading-relaxed"
              placeholder={
                question.type === "LONG"
                  ? "Write a full answer — structure it, and show your reasoning."
                  : "Your answer…"
              }
              value={current.text}
              onChange={(e) =>
                setAnswers((c) => ({ ...c, [question.id]: { ...current, text: e.target.value } }))
              }
            />
          )}
        </div>

        {question.type === "MULTI" && (
          <p className="mt-2 text-xs text-faint">Select every correct option — partial answers score zero.</p>
        )}

        <div className="mt-5 border-t border-rule pt-4">
          <span className="label">How sure are you?</span>
          <div className="flex gap-1.5">
            {[
              { level: 1, label: "Guessing" },
              { level: 2, label: "Fairly sure" },
              { level: 3, label: "Certain" },
            ].map((option) => (
              <button
                key={option.level}
                onClick={() =>
                  setAnswers((c) => ({
                    ...c,
                    [question.id]: { ...current, confidence: option.level },
                  }))
                }
                className="chip transition-colors"
                style={
                  current.confidence === option.level
                    ? { background: "var(--ink)", color: "var(--paper)", borderColor: "var(--ink)" }
                    : undefined
                }
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-faint">
            Being certain and wrong is the most useful thing to know before an exam.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => setCursor((c) => Math.max(0, c - 1))}
          disabled={cursor === 0}
          className="btn btn-ghost"
        >
          ← Back
        </button>

        <div className="flex flex-wrap justify-center gap-1">
          {questions.map((q, index) => {
            const done = (answers[q.id]?.selected.length ?? 0) > 0 || (answers[q.id]?.text.trim().length ?? 0) > 0;
            return (
              <button
                key={q.id}
                onClick={() => setCursor(index)}
                className="h-1.5 w-4 rounded-full transition-colors"
                style={{
                  background:
                    index === cursor
                      ? "var(--ink)"
                      : flagged.has(q.id)
                        ? "var(--gold)"
                        : done
                          ? "var(--teal)"
                          : "var(--rule)",
                }}
                aria-label={`Question ${index + 1}`}
              />
            );
          })}
        </div>

        {cursor === questions.length - 1 ? (
          <button onClick={submit} className="btn btn-primary">
            Submit ({answered}/{questions.length})
          </button>
        ) : (
          <button onClick={() => setCursor((c) => c + 1)} className="btn btn-ink">
            Next →
          </button>
        )}
      </div>
    </div>
  );
}

function Results({
  quiz,
  results,
  onRetake,
}: {
  quiz: { id: string; title: string; noteId: string | null; noteTitle: string | null };
  results: any;
  onRetake: () => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const wrong = results.results.filter((r: any) => !r.isCorrect);
  const overconfident = results.results.filter((r: any) => r.miscalibrated);

  const byTopic = useMemo(() => {
    const map = new Map<string, { correct: number; total: number }>();
    for (const item of results.results) {
      const bucket = map.get(item.topic) ?? { correct: 0, total: 0 };
      bucket.total += 1;
      if (item.isCorrect) bucket.correct += 1;
      map.set(item.topic, bucket);
    }
    return [...map.entries()].sort((a, b) => a[1].correct / a[1].total - b[1].correct / b[1].total);
  }, [results]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumb quiz={quiz} />

      <div className="card p-7 text-center">
        <p className="eyebrow">Result</p>
        <div
          className="mt-3 font-display text-[4rem] leading-none"
          style={{ color: scoreColor(results.percent) }}
        >
          {results.percent}%
        </div>
        <p className="mt-2 text-[15px] text-soft">
          {results.score} of {results.maxScore} marks · {Math.round(results.durationSec / 60)} minutes
        </p>
        {results.overall && (
          <p className="mx-auto mt-5 max-w-lg border-t border-rule pt-5 text-left text-[14.5px] leading-relaxed text-soft">
            {results.overall}
          </p>
        )}
      </div>

      {overconfident.length > 0 && (
        <Notice tone="error">
          <strong className="font-semibold">
            {overconfident.length} answer{overconfident.length === 1 ? "" : "s"} you were certain about
            {overconfident.length === 1 ? " was" : " were"} wrong.
          </strong>{" "}
          <span className="text-soft">
            These are the gaps most likely to cost you marks, because you don't know you have them.
            Start your revision here.
          </span>
        </Notice>
      )}

      {byTopic.length > 1 && (
        <div className="card p-5">
          <div className="eyebrow">By topic</div>
          <div className="mt-3 space-y-2.5">
            {byTopic.map(([topic, stat]) => (
              <div key={topic}>
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13.5px]">{topic || "General"}</span>
                  <span className="font-mono text-[11px] text-faint">
                    {stat.correct}/{stat.total}
                  </span>
                </div>
                <ProgressBar
                  value={(stat.correct / stat.total) * 100}
                  tone={stat.correct / stat.total >= 0.7 ? "teal" : "accent"}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2.5">
        <h2 className="text-lg">
          Review {wrong.length > 0 && <span className="text-soft">— {wrong.length} to look at</span>}
        </h2>
        {results.results.map((item: any) => (
          <div key={item.questionId} className="card overflow-hidden">
            <button
              onClick={() => setOpen(open === item.index ? null : item.index)}
              className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sunken"
            >
              <span
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-white"
                style={{ background: item.isCorrect ? "var(--teal)" : "var(--accent)" }}
                aria-hidden
              >
                {item.isCorrect ? "✓" : "✕"}
              </span>
              <span className="flex-1 text-[14.5px] leading-snug">{item.prompt}</span>
              <span className="shrink-0 font-mono text-[11px] text-faint">
                {item.awarded}/{item.points}
              </span>
            </button>

            {open === item.index && (
              <div className="space-y-3 border-t border-rule px-4 py-4 text-[14px]">
                {item.options.length > 0 ? (
                  <div className="space-y-1.5">
                    {item.options.map((option: string, index: number) => {
                      const isKey = Array.isArray(item.correct) && item.correct.includes(index);
                      const picked = Array.isArray(item.response) && item.response.includes(index);
                      return (
                        <div
                          key={index}
                          className="flex items-start gap-2 rounded-[3px] px-2.5 py-1.5"
                          style={{
                            background: isKey
                              ? "color-mix(in srgb, var(--teal) 10%, transparent)"
                              : picked
                                ? "var(--accent-soft)"
                                : "transparent",
                          }}
                        >
                          <span className="font-mono text-[10px] text-faint">
                            {String.fromCharCode(65 + index)}
                          </span>
                          <span className="flex-1">{option}</span>
                          {isKey && <span className="text-[11px] font-semibold" style={{ color: "var(--teal)" }}>key</span>}
                          {picked && !isKey && <span className="text-[11px] font-semibold text-accent">yours</span>}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <div>
                      <div className="eyebrow mb-1">Your answer</div>
                      <p className="whitespace-pre-wrap text-soft">
                        {typeof item.response === "string" && item.response.trim()
                          ? item.response
                          : "(left blank)"}
                      </p>
                    </div>
                    <div>
                      <div className="eyebrow mb-1">Model answer</div>
                      <p className="text-soft">{item.correct}</p>
                    </div>
                  </>
                )}

                {item.feedback && (
                  <div className="border-l-2 border-accent bg-accent-soft px-3 py-2">
                    <div className="eyebrow mb-1">Marker's note</div>
                    <p>{item.feedback}</p>
                  </div>
                )}

                <div
                  className="prose-note border-l-2 px-3 py-2 text-[14px]"
                  style={{ borderColor: "var(--teal)", background: "color-mix(in srgb, var(--teal) 7%, transparent)" }}
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(item.explanation) }}
                />

                {item.sourceQuote && (
                  <div className="text-[13px] text-faint">
                    <span className="eyebrow">From your notes — </span>“{item.sourceQuote}”
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button onClick={onRetake} className="btn btn-ghost">
          Retake this test
        </button>
        {quiz.noteId && (
          <Link href={`/app/notes/${quiz.noteId}`} className="btn btn-primary">
            Back to the note
          </Link>
        )}
      </div>
    </div>
  );
}

function Breadcrumb({ quiz }: { quiz: { noteId: string | null; noteTitle: string | null } }) {
  return (
    <div className="flex items-center gap-2 text-xs text-faint">
      <Link href="/app/notes" className="hover:text-accent">
        Notes
      </Link>
      {quiz.noteId && (
        <>
          <span aria-hidden>/</span>
          <Link href={`/app/notes/${quiz.noteId}`} className="hover:text-accent">
            {quiz.noteTitle}
          </Link>
        </>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="text-center">
      <div className="font-display text-[22px] leading-none">{value}</div>
      <div className="eyebrow mt-1">{label}</div>
    </div>
  );
}

function scoreColor(percent: number) {
  return percent >= 80 ? "var(--teal)" : percent >= 60 ? "var(--gold)" : "var(--accent)";
}

function formatClock(total: number) {
  const m = Math.floor(Math.max(0, total) / 60);
  const s = Math.max(0, total) % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const TYPE_LABEL: Record<string, string> = {
  MCQ: "Multiple choice",
  MULTI: "Select all",
  TF: "True / false",
  SHORT: "Short answer",
  LONG: "Extended answer",
  CLOZE: "Fill the blank",
};

const MODE_LABEL: Record<string, string> = {
  PRACTICE: "Practice set",
  EXAM: "Timed exam",
  ADAPTIVE: "Diagnostic",
  WEAK_AREAS: "Targeted retake",
};
