"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner } from "@/components/ui";

export function GenerateDeckPanel({
  noteId,
  decks,
  enabled,
}: {
  noteId: string;
  decks: { id: string; title: string; due: number; _count: { cards: number } }[];
  enabled: boolean;
}) {
  const router = useRouter();
  const [count, setCount] = useState(30);
  const [focusWeak, setFocusWeak] = useState(false);
  const [appendTo, setAppendTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/decks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        noteId,
        count,
        focusWeakAreas: focusWeak,
        appendToDeckId: appendTo || null,
      }),
    });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(data.error);
      return;
    }
    router.push(`/app/study/${data.deck.id}`);
  }

  return (
    <div className="card p-5">
      <h3 className="font-display text-[17px]">Flashcards</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-soft">
        One fact per card, scheduled by SM-2 so each comes back just before you'd forget it.
      </p>

      {error && (
        <div className="mt-3">
          <Notice tone="error" onDismiss={() => setError(null)}>
            {error}
          </Notice>
        </div>
      )}

      <div className="mt-4 space-y-3">
        <div className="flex items-center gap-3">
          <label className="label mb-0 shrink-0" htmlFor="card-count">
            Cards
          </label>
          <input
            id="card-count"
            type="range"
            min={10}
            max={80}
            step={5}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="flex-1 accent-[var(--accent)]"
          />
          <span className="w-8 text-right font-mono text-[13px]">{count}</span>
        </div>

        {decks.length > 0 && (
          <select className="field text-[13.5px]" value={appendTo} onChange={(e) => setAppendTo(e.target.value)}>
            <option value="">Create a new deck</option>
            {decks.map((deck) => (
              <option key={deck.id} value={deck.id}>
                Add to “{deck.title}”
              </option>
            ))}
          </select>
        )}

        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-soft">
          <input
            type="checkbox"
            checked={focusWeak}
            onChange={(e) => setFocusWeak(e.target.checked)}
            className="accent-[var(--accent)]"
          />
          Weight toward topics I've been getting wrong
        </label>

        <button onClick={generate} disabled={busy || !enabled} className="btn btn-primary w-full py-2.5">
          {busy ? <Spinner /> : null}
          {busy ? "Writing cards…" : appendTo ? "Add more cards" : "Generate deck"}
        </button>
        {!enabled && <p className="text-xs text-faint">Add ANTHROPIC_API_KEY to enable this.</p>}
      </div>

      {decks.length > 0 && (
        <div className="mt-4 space-y-1.5 border-t border-rule pt-4">
          {decks.map((deck) => (
            <Link
              key={deck.id}
              href={`/app/study/${deck.id}`}
              className="flex items-center justify-between gap-2 rounded-[3px] px-2.5 py-2 transition-colors hover:bg-sunken"
            >
              <span className="truncate text-[13.5px]">{deck.title}</span>
              <span className="shrink-0 font-mono text-[11px] text-faint">
                {deck.due > 0 && <span className="text-accent">{deck.due} due · </span>}
                {deck._count.cards} cards
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
