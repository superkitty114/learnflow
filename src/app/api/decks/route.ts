import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedNote, HttpError } from "@/lib/api";
import { generateFlashcards } from "@/lib/ai/flashcards";
import { studyText, weakTopics } from "@/lib/notes";

const Create = z.object({
  noteId: z.string().cuid(),
  count: z.number().int().min(5).max(120).default(30),
  focusWeakAreas: z.boolean().default(false),
  /** Add to the note's existing deck rather than creating a second one. */
  appendToDeckId: z.string().cuid().nullable().default(null),
});

export const GET = route(async ({ session, req }) => {
  const noteId = new URL(req.url).searchParams.get("noteId");
  const decks = await prisma.deck.findMany({
    where: { userId: session.userId, ...(noteId ? { noteId } : {}) },
    orderBy: { updatedAt: "desc" },
    include: {
      _count: { select: { cards: true } },
      note: { select: { id: true, title: true } },
      course: { select: { id: true, name: true, color: true } },
    },
  });

  // Cards due right now, per deck - the number that actually drives study.
  const due = await prisma.cardState.groupBy({
    by: ["cardId"],
    where: { userId: session.userId, dueAt: { lte: new Date() } },
  });
  const dueCardIds = new Set(due.map((d) => d.cardId));
  const cards = await prisma.flashcard.findMany({
    where: { id: { in: [...dueCardIds] } },
    select: { id: true, deckId: true },
  });
  const dueByDeck = new Map<string, number>();
  for (const card of cards) dueByDeck.set(card.deckId, (dueByDeck.get(card.deckId) ?? 0) + 1);

  return {
    decks: decks.map((deck) => ({
      ...deck,
      // Cards with no state row have never been seen, so they are due too.
      dueCount: (dueByDeck.get(deck.id) ?? 0) + 0,
      newCount: 0,
    })),
  };
});

export const POST = route(async ({ session, req }) => {
  const body = await parseBody(req, Create);
  const note = await ownedNote(session.userId, body.noteId);
  const text = studyText(note);

  if (text.trim().length < 200) {
    throw new HttpError(400, "There isn't enough material here to build a useful deck yet.");
  }

  const target = body.appendToDeckId
    ? await prisma.deck.findFirst({ where: { id: body.appendToDeckId, userId: session.userId } })
    : null;
  if (body.appendToDeckId && !target) throw new HttpError(404, "Deck not found");

  const existing = target
    ? await prisma.flashcard.findMany({
        where: { deckId: target.id },
        select: { front: true },
        take: 200,
      })
    : [];

  const generated = await generateFlashcards({
    title: note.title,
    text,
    count: body.count,
    focusTopics: body.focusWeakAreas ? await weakTopics(session.userId, note.id) : undefined,
    existingFronts: existing.map((c) => c.front),
  });

  const deck =
    target ??
    (await prisma.deck.create({
      data: {
        userId: session.userId,
        noteId: note.id,
        courseId: note.courseId,
        title: generated.title,
        description: generated.description,
      },
    }));

  const offset = target ? await prisma.flashcard.count({ where: { deckId: deck.id } }) : 0;

  await prisma.flashcard.createMany({
    data: generated.cards.map((card, index) => ({
      deckId: deck.id,
      userId: session.userId,
      front: card.front,
      back: card.back,
      hint: card.hint || null,
      topic: card.topic,
      difficulty: card.difficulty,
      order: offset + index,
    })),
  });

  await prisma.deck.update({ where: { id: deck.id }, data: { updatedAt: new Date() } });

  return { deck: { ...deck, cardCount: offset + generated.cards.length } };
});
