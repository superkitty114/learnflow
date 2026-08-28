import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedDeck } from "@/lib/api";

const Update = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(500).optional(),
});

export const GET = route(async ({ session, params }) => {
  await ownedDeck(session.userId, params.id);
  const deck = await prisma.deck.findUnique({
    where: { id: params.id },
    include: {
      note: { select: { id: true, title: true } },
      cards: { orderBy: { order: "asc" }, include: { state: true } },
    },
  });
  return { deck };
});

export const PATCH = route(async ({ session, req, params }) => {
  await ownedDeck(session.userId, params.id);
  const data = await parseBody(req, Update);
  const deck = await prisma.deck.update({ where: { id: params.id }, data });
  return { deck };
});

export const DELETE = route(async ({ session, params }) => {
  await ownedDeck(session.userId, params.id);
  await prisma.deck.delete({ where: { id: params.id } });
  return { ok: true };
});
