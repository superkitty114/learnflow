import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedDeck } from "@/lib/api";

const Create = z.object({
  front: z.string().trim().min(1).max(1000),
  back: z.string().trim().min(1).max(2000),
  hint: z.string().max(500).nullable().default(null),
  topic: z.string().max(120).default(""),
});

export const POST = route(async ({ session, req, params }) => {
  const deck = await ownedDeck(session.userId, params.id);
  const data = await parseBody(req, Create);
  const order = await prisma.flashcard.count({ where: { deckId: deck.id } });

  const card = await prisma.flashcard.create({
    data: { ...data, deckId: deck.id, userId: session.userId, order },
  });
  return { card };
});
