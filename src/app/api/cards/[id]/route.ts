import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";

const Update = z.object({
  front: z.string().trim().min(1).max(1000).optional(),
  back: z.string().trim().min(1).max(2000).optional(),
  hint: z.string().max(500).nullable().optional(),
  starred: z.boolean().optional(),
});

async function owned(userId: string, id: string) {
  const card = await prisma.flashcard.findFirst({ where: { id, userId } });
  if (!card) throw new HttpError(404, "Card not found");
  return card;
}

export const PATCH = route(async ({ session, req, params }) => {
  await owned(session.userId, params.id);
  const data = await parseBody(req, Update);
  const card = await prisma.flashcard.update({ where: { id: params.id }, data });
  return { card };
});

export const DELETE = route(async ({ session, params }) => {
  await owned(session.userId, params.id);
  await prisma.flashcard.delete({ where: { id: params.id } });
  return { ok: true };
});
