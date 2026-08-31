import Link from "next/link";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { Empty, Stat } from "@/components/ui";

export const metadata = { title: "Review" };
export const dynamic = "force-dynamic";

export default async function StudyPage() {
  const user = await requireUser();
  const now = new Date();

  const [decks, dueTotal, newTotal, reviewsToday] = await Promise.all([
    prisma.deck.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      include: {
        _count: { select: { cards: true } },
        note: { select: { id: true, title: true } },
        course: { select: { name: true, color: true } },
      },
    }),
    prisma.flashcard.count({ where: { userId: user.id, state: { dueAt: { lte: now } } } }),
    prisma.flashcard.count({ where: { userId: user.id, state: { is: null } } }),
    prisma.reviewLog.count({
      where: { userId: user.id, reviewedAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
    }),
  ]);

  const counts = await Promise.all(
    decks.map(async (deck) => ({
      id: deck.id,
      due: await prisma.flashcard.count({
        where: { deckId: deck.id, state: { dueAt: { lte: now } } },
      }),
      fresh: await prisma.flashcard.count({ where: { deckId: deck.id, state: { is: null } } }),
    })),
  );
  const byDeck = new Map(counts.map((c) => [c.id, c]));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Spaced repetition</p>
          <h1 className="mt-1.5 text-[2rem]">Review</h1>
        </div>
        {dueTotal + newTotal > 0 && (
          <Link href="/app/study/all" className="btn btn-primary px-6 py-2.5">
            Study everything due ({Math.min(dueTotal + newTotal, 40)})
          </Link>
        )}
      </header>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Due now" value={dueTotal} hint="Scheduled by SM-2" />
        <Stat label="Never seen" value={newTotal} hint="New cards" />
        <Stat label="Reviewed today" value={reviewsToday} hint="Last 24 hours" />
      </div>

      {decks.length === 0 ? (
        <Empty
          title="No decks yet"
          body="Open any note and generate a deck — Claude writes one fact per card, and LearnFlow schedules them so each comes back right before you'd forget it."
          action={
            <Link href="/app/notes" className="btn btn-primary">
              Go to your notes
            </Link>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {decks.map((deck) => {
            const count = byDeck.get(deck.id);
            const ready = (count?.due ?? 0) + (count?.fresh ?? 0);
            return (
              <Link key={deck.id} href={`/app/study/${deck.id}`} className="card p-4 transition-transform hover:-translate-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-[16.5px] font-semibold leading-snug">{deck.title}</h2>
                  {ready > 0 && (
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold text-white"
                      style={{ background: "var(--accent)" }}
                    >
                      {ready}
                    </span>
                  )}
                </div>
                {deck.description && (
                  <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-soft">{deck.description}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="chip">{deck._count.cards} cards</span>
                  {count?.due ? <span className="chip">{count.due} due</span> : null}
                  {count?.fresh ? <span className="chip">{count.fresh} new</span> : null}
                  {deck.course && <span className="chip">{deck.course.name}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
