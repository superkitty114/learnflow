import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { StudySession } from "./session";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ deckId: string }> }) {
  const { deckId } = await params;
  if (deckId === "all") return { title: "Review everything" };
  const deck = await prisma.deck.findUnique({ where: { id: deckId }, select: { title: true } });
  return { title: deck?.title ?? "Deck" };
}

export default async function DeckPage({ params }: { params: Promise<{ deckId: string }> }) {
  const user = await requireUser();
  const { deckId } = await params;
  const everything = deckId === "all";

  const deck = everything
    ? null
    : await prisma.deck.findFirst({
        where: { id: deckId, userId: user.id },
        include: { note: { select: { id: true, title: true } } },
      });

  if (!everything && !deck) notFound();

  const scope = { userId: user.id, ...(everything ? {} : { deckId }) };

  const cards = await prisma.flashcard.findMany({
    where: scope,
    include: { state: true, deck: { select: { id: true, title: true } } },
    orderBy: { order: "asc" },
  });

  return (
    <StudySession
      deck={{
        id: deckId,
        title: everything ? "Everything due" : deck!.title,
        description: everything ? "Cards from every deck, oldest due first." : deck!.description,
        noteId: everything ? null : deck!.noteId,
        noteTitle: everything ? null : (deck!.note?.title ?? null),
        everything,
      }}
      cards={cards.map((card) => ({
        id: card.id,
        front: card.front,
        back: card.back,
        hint: card.hint,
        topic: card.topic,
        starred: card.starred,
        deckTitle: card.deck.title,
        dueAt: card.state?.dueAt.toISOString() ?? null,
        repetitions: card.state?.repetitions ?? 0,
        lapses: card.state?.lapses ?? 0,
      }))}
      aiEnabled={integrations().ai}
    />
  );
}
