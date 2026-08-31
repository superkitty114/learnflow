import { prisma } from "@/lib/prisma";
import { route } from "@/lib/api";

/**
 * The cards to study right now, across every deck: cards whose due date has
 * passed first (oldest due first), then unseen cards, capped so a session is
 * finishable rather than infinite.
 */
export const GET = route(async ({ session, req }) => {
  const url = new URL(req.url);
  const deckId = url.searchParams.get("deckId");
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 40), 100);
  const scope = { userId: session.userId, ...(deckId ? { deckId } : {}) };

  const due = await prisma.flashcard.findMany({
    where: { ...scope, state: { dueAt: { lte: new Date() } } },
    include: { state: true, deck: { select: { id: true, title: true } } },
    orderBy: { state: { dueAt: "asc" } },
    take: limit,
  });

  const fresh = due.length < limit
    ? await prisma.flashcard.findMany({
        where: { ...scope, state: { is: null } },
        include: { state: true, deck: { select: { id: true, title: true } } },
        orderBy: [{ deckId: "asc" }, { order: "asc" }],
        take: limit - due.length,
      })
    : [];

  const [dueTotal, newTotal] = await Promise.all([
    prisma.flashcard.count({ where: { ...scope, state: { dueAt: { lte: new Date() } } } }),
    prisma.flashcard.count({ where: { ...scope, state: { is: null } } }),
  ]);

  return {
    cards: [...due, ...fresh],
    counts: { due: dueTotal, new: newTotal, total: dueTotal + newTotal },
  };
});
