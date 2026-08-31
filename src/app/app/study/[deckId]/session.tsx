"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner, ProgressBar, Empty, Tabs } from "@/components/ui";

type Card = {
  id: string;
  front: string;
  back: string;
  hint: string | null;
  topic: string;
  starred: boolean;
  deckTitle: string;
  dueAt: string | null;
  repetitions: number;
  lapses: number;
};

type Mode = "review" | "write" | "match" | "browse";

/** SM-2 answer buttons. Grades map onto "again / hard / good / easy". */
const GRADES = [
  { grade: 1, label: "Again", hint: "No idea", color: "var(--accent)" },
  { grade: 3, label: "Hard", hint: "Struggled", color: "var(--gold)" },
  { grade: 4, label: "Good", hint: "Got it", color: "var(--teal)" },
  { grade: 5, label: "Easy", hint: "Instant", color: "var(--ink-faint)" },
] as const;

export function StudySession({
  deck,
  cards,
  aiEnabled,
}: {
  deck: {
    id: string;
    title: string;
    description: string;
    noteId: string | null;
    noteTitle: string | null;
    everything: boolean;
  };
  cards: Card[];
  aiEnabled: boolean;
}) {
  const [mode, setMode] = useState<Mode>("review");

  const queue = useMemo(() => {
    const now = Date.now();
    const due = cards.filter((c) => c.dueAt && new Date(c.dueAt).getTime() <= now);
    const fresh = cards.filter((c) => !c.dueAt);
    due.sort((a, b) => new Date(a.dueAt!).getTime() - new Date(b.dueAt!).getTime());
    return [...due, ...fresh].slice(0, 40);
  }, [cards]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-faint">
          <Link href="/app/study" className="hover:text-accent">
            Review
          </Link>
          {deck.noteId && (
            <>
              <span aria-hidden>/</span>
              <Link href={`/app/notes/${deck.noteId}`} className="hover:text-accent">
                {deck.noteTitle}
              </Link>
            </>
          )}
        </div>
        <h1 className="text-[2rem]">{deck.title}</h1>
        {deck.description && <p className="text-[14.5px] text-soft">{deck.description}</p>}
      </header>

      <Tabs<Mode>
        active={mode}
        onChange={setMode}
        tabs={[
          { id: "review", label: "Review", badge: queue.length },
          { id: "write", label: "Write" },
          { id: "match", label: "Match" },
          { id: "browse", label: "All cards", badge: cards.length },
        ]}
      />

      {mode === "review" && <ReviewMode queue={queue} total={cards.length} />}
      {mode === "write" && <WriteMode cards={queue.length ? queue : cards} aiEnabled={aiEnabled} />}
      {mode === "match" && <MatchMode cards={cards} />}
      {mode === "browse" && <BrowseMode cards={cards} />}
    </div>
  );
}

// --- Review (flip + SM-2 grading) -------------------------------------------

function ReviewMode({ queue, total }: { queue: Card[]; total: number }) {
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [done, setDone] = useState<{ again: number; good: number }>({ again: 0, good: 0 });
  const [busy, setBusy] = useState(false);
  const started = useRef(Date.now());
  // Keyboard shortcuts reach the newest grade() without re-binding the
  // listener every time a card's state changes.
  const gradeRef = useRef<(value: number) => void>(() => {});

  const card = queue[index];

  useEffect(() => {
    started.current = Date.now();
    setRevealed(false);
    setShowHint(false);
  }, [index]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!card) return;
      if (event.code === "Space") {
        event.preventDefault();
        setRevealed(true);
      } else if (revealed && /^[1-4]$/.test(event.key)) {
        gradeRef.current(GRADES[Number(event.key) - 1].grade);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [card, revealed]);

  async function grade(value: number) {
    if (!card || busy) return;
    setBusy(true);
    await fetch(`/api/cards/${card.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grade: value, elapsedMs: Date.now() - started.current }),
    });
    setDone((current) =>
      value < 3 ? { ...current, again: current.again + 1 } : { ...current, good: current.good + 1 },
    );
    setBusy(false);
    setIndex((i) => i + 1);
  }

  gradeRef.current = grade;

  if (!total) {
    return (
      <Empty
        title="This deck is empty"
        body="Generate cards from the note this deck belongs to."
        action={
          <Link href="/app/notes" className="btn btn-primary">
            Open your notes
          </Link>
        }
      />
    );
  }

  if (!card) {
    const reviewed = done.again + done.good;
    return (
      <div className="card p-8 text-center">
        <div className="text-4xl" aria-hidden>
          ✓
        </div>
        <h2 className="mt-3 text-[1.7rem]">
          {reviewed ? "Session complete" : "Nothing due right now"}
        </h2>
        <p className="mt-2 text-[15px] text-soft">
          {reviewed
            ? `${reviewed} cards reviewed — ${done.good} solid, ${done.again} to see again soon.`
            : "Every card in this deck is scheduled for later. Come back when they're due, or use Write mode to drill anyway."}
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <button
            onClick={() => {
              setIndex(0);
              setDone({ again: 0, good: 0 });
              router.refresh();
            }}
            className="btn btn-ghost"
          >
            Refresh queue
          </button>
          <Link href="/app/study" className="btn btn-primary">
            Back to decks
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <ProgressBar value={(index / queue.length) * 100} tone="teal" />
        <span className="shrink-0 font-mono text-[11px] text-faint">
          {index + 1}/{queue.length}
        </span>
      </div>

      <div className="card flex min-h-[320px] flex-col p-7">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {card.topic && <span className="chip">{card.topic}</span>}
            {card.lapses > 2 && <span className="chip" style={{ color: "var(--accent)" }}>tricky</span>}
            {card.repetitions === 0 && <span className="chip">new</span>}
          </div>
          <span className="font-mono text-[10px] text-faint">{card.deckTitle}</span>
        </div>

        <div className="flex flex-1 flex-col items-center justify-center gap-5 py-8 text-center">
          <p className="font-display text-[24px] leading-snug">{card.front}</p>

          {revealed ? (
            <div className="flip-face w-full border-t border-rule pt-6">
              <p className="text-[17px] leading-relaxed">{card.back}</p>
            </div>
          ) : (
            <>
              {showHint && card.hint && <p className="text-[14px] italic text-soft">{card.hint}</p>}
              <div className="flex gap-2">
                <button onClick={() => setRevealed(true)} className="btn btn-ink px-7 py-2.5">
                  Show answer
                </button>
                {card.hint && !showHint && (
                  <button onClick={() => setShowHint(true)} className="btn btn-ghost">
                    Hint
                  </button>
                )}
              </div>
              <p className="font-mono text-[10px] text-faint">SPACE to reveal</p>
            </>
          )}
        </div>

        {revealed && (
          <div className="grid grid-cols-4 gap-1.5 border-t border-rule pt-4">
            {GRADES.map((option, i) => (
              <button
                key={option.grade}
                onClick={() => grade(option.grade)}
                disabled={busy}
                className="rounded-[3px] border px-2 py-2.5 transition-colors"
                style={{ borderColor: option.color }}
              >
                <div className="text-[13px] font-semibold" style={{ color: option.color }}>
                  {option.label}
                </div>
                <div className="text-[10.5px] text-faint">{option.hint}</div>
                <div className="mt-0.5 font-mono text-[9px] text-faint">{i + 1}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// --- Write (typed recall, graded by Claude) ----------------------------------

function WriteMode({ cards, aiEnabled }: { cards: Card[]; aiEnabled: boolean }) {
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<{ correct: boolean; feedback: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [score, setScore] = useState({ right: 0, total: 0 });

  const card = cards[index];

  async function check(event: React.FormEvent) {
    event.preventDefault();
    if (!card || busy) return;
    setBusy(true);

    const response = await fetch(`/api/cards/${card.id}/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer }),
    });
    const data = await response.json();
    setBusy(false);

    if (!response.ok) {
      setResult({ correct: false, feedback: data.error });
      return;
    }
    setResult(data);
    setScore((s) => ({ right: s.right + (data.correct ? 1 : 0), total: s.total + 1 }));

    // Feed the outcome back into the schedule.
    await fetch(`/api/cards/${card.id}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grade: data.correct ? 4 : 1 }),
    });
  }

  function next() {
    setAnswer("");
    setResult(null);
    setIndex((i) => i + 1);
  }

  if (!card) {
    return (
      <div className="card p-8 text-center">
        <h2 className="text-[1.6rem]">Done</h2>
        <p className="mt-2 text-soft">
          {score.right} of {score.total} recalled correctly.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!aiEnabled && (
        <Notice tone="info">
          Without Claude connected, answers are checked by exact match only. Add
          ANTHROPIC_API_KEY so a correct paraphrase counts.
        </Notice>
      )}

      <div className="flex items-center gap-3">
        <ProgressBar value={(index / cards.length) * 100} tone="teal" />
        <span className="shrink-0 font-mono text-[11px] text-faint">
          {index + 1}/{cards.length}
        </span>
      </div>

      <form onSubmit={check} className="card space-y-4 p-7">
        <p className="font-display text-[22px] leading-snug">{card.front}</p>

        <textarea
          className="field min-h-[110px] text-[15px]"
          autoFocus
          disabled={Boolean(result)}
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Type what you remember — your own words are fine."
        />

        {result ? (
          <div className="space-y-3">
            <div
              className="border-l-2 px-3.5 py-2.5"
              style={{
                borderColor: result.correct ? "var(--teal)" : "var(--accent)",
                background: result.correct
                  ? "color-mix(in srgb, var(--teal) 8%, transparent)"
                  : "var(--accent-soft)",
              }}
            >
              <div className="text-[13px] font-semibold" style={{ color: result.correct ? "var(--teal)" : "var(--accent)" }}>
                {result.correct ? "Correct" : "Not quite"}
              </div>
              <p className="mt-1 text-[14px] text-soft">{result.feedback}</p>
            </div>
            <div className="border-t border-rule pt-3">
              <div className="eyebrow mb-1">Expected answer</div>
              <p className="text-[15px]">{card.back}</p>
            </div>
            <button type="button" onClick={next} className="btn btn-primary w-full py-2.5">
              Next card →
            </button>
          </div>
        ) : (
          <button disabled={busy} className="btn btn-ink w-full py-2.5">
            {busy ? <Spinner /> : null} Check my answer
          </button>
        )}
      </form>
    </div>
  );
}

// --- Match (timed pairing game) ----------------------------------------------

function MatchMode({ cards }: { cards: Card[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [matched, setMatched] = useState<Set<string>>(new Set());
  const [wrong, setWrong] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);

  const [pool, setPool] = useState(() => shuffle(cards).slice(0, 6));
  const tiles = useMemo(
    () =>
      shuffle([
        ...pool.map((card) => ({ key: `f-${card.id}`, cardId: card.id, text: card.front, side: "front" as const })),
        ...pool.map((card) => ({ key: `b-${card.id}`, cardId: card.id, text: card.back, side: "back" as const })),
      ]),
    [pool],
  );

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setElapsed((e) => e + 0.1), 100);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    if (matched.size && matched.size === pool.length) setRunning(false);
  }, [matched, pool.length]);

  function tap(tile: { key: string; cardId: string; side: string }) {
    if (matched.has(tile.cardId)) return;
    if (!running) setRunning(true);

    if (!picked) {
      setPicked(tile.key);
      return;
    }
    if (picked === tile.key) {
      setPicked(null);
      return;
    }

    const [, pickedId] = picked.split("-");
    const pickedSide = picked[0];

    if (pickedId === tile.cardId && pickedSide !== tile.side[0]) {
      setMatched((current) => new Set(current).add(tile.cardId));
      setPicked(null);
    } else {
      setWrong(tile.key);
      setTimeout(() => {
        setWrong(null);
        setPicked(null);
      }, 380);
    }
  }

  if (cards.length < 3) {
    return <Empty title="Not enough cards" body="Match mode needs at least three cards in the deck." />;
  }

  const complete = matched.size === pool.length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[22px] tabular-nums">{elapsed.toFixed(1)}s</span>
        <span className="text-[13px] text-soft">
          {matched.size}/{pool.length} pairs
        </span>
      </div>

      {complete ? (
        <div className="card p-8 text-center">
          <div className="text-3xl" aria-hidden>
            ⚡
          </div>
          <h2 className="mt-2 text-[1.7rem]">{elapsed.toFixed(1)} seconds</h2>
          <p className="mt-1 text-soft">All six pairs matched.</p>
          <button
            onClick={() => {
              setPool(shuffle(cards).slice(0, 6));
              setMatched(new Set());
              setElapsed(0);
              setPicked(null);
              setRunning(false);
            }}
            className="btn btn-primary mt-5"
          >
            Play again
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tiles.map((tile) => {
            const isMatched = matched.has(tile.cardId);
            const isPicked = picked === tile.key;
            const isWrong = wrong === tile.key;
            return (
              <button
                key={tile.key}
                onClick={() => tap(tile)}
                disabled={isMatched}
                className="min-h-[92px] rounded-[3px] border px-3 py-3 text-left text-[13px] leading-snug transition-all"
                style={{
                  borderColor: isWrong ? "var(--accent)" : isPicked ? "var(--ink)" : "var(--rule)",
                  background: isMatched
                    ? "color-mix(in srgb, var(--teal) 12%, transparent)"
                    : isPicked
                      ? "var(--sunken)"
                      : "var(--raised)",
                  opacity: isMatched ? 0.35 : 1,
                  transform: isWrong ? "translateX(-3px)" : undefined,
                }}
              >
                {tile.text}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// --- Browse -------------------------------------------------------------------

function BrowseMode({ cards }: { cards: Card[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const filtered = cards.filter(
    (card) =>
      !query.trim() ||
      `${card.front} ${card.back} ${card.topic}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="space-y-3">
      <input
        className="field"
        placeholder="Filter cards…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="card divide-y divide-rule">
        {filtered.map((card) => (
          <div key={card.id} className="grid gap-2 px-4 py-3 sm:grid-cols-2">
            <div className="text-[14px] font-semibold">{card.front}</div>
            <div className="text-[14px] text-soft">{card.back}</div>
            <div className="col-span-full flex items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {card.topic && <span className="chip">{card.topic}</span>}
                {card.dueAt && (
                  <span className="chip">
                    due {new Date(card.dueAt).toLocaleDateString("en", { day: "numeric", month: "short" })}
                  </span>
                )}
                {card.repetitions > 0 && <span className="chip">seen {card.repetitions}×</span>}
              </div>
              <button
                className="btn btn-quiet"
                onClick={async () => {
                  await fetch(`/api/cards/${card.id}`, { method: "DELETE" });
                  router.refresh();
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-soft">No cards match that.</p>
        )}
      </div>
    </div>
  );
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
