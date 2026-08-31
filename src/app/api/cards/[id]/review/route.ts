import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";
import { schedule, type Grade } from "@/lib/sm2";
import { recordActivity } from "@/lib/gamify";

const Body = z.object({
  grade: z.number().int().min(0).max(5),
  elapsedMs: z.number().int().min(0).max(600000).default(0),
});

/** Records a review and reschedules the card with SM-2. */
export const POST = route(async ({ session, req, params }) => {
  const { grade, elapsedMs } = await parseBody(req, Body);

  const card = await prisma.flashcard.findFirst({
    where: { id: params.id, userId: session.userId },
    include: { state: true },
  });
  if (!card) throw new HttpError(404, "Card not found");

  const current = card.state ?? {
    ease: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    learning: true,
  };

  const next = schedule(
    {
      ease: current.ease,
      intervalDays: current.intervalDays,
      repetitions: current.repetitions,
      lapses: current.lapses,
      learning: current.learning,
    },
    grade as Grade,
  );

  const data = {
    ease: next.ease,
    intervalDays: next.intervalDays,
    repetitions: next.repetitions,
    lapses: next.lapses,
    learning: next.learning,
    dueAt: next.dueAt,
    lastGrade: grade,
    lastReviewed: new Date(),
  };

  const [state] = await prisma.$transaction([
    prisma.cardState.upsert({
      where: { cardId: card.id },
      create: { cardId: card.id, userId: session.userId, ...data },
      update: data,
    }),
    prisma.reviewLog.create({
      data: { cardId: card.id, userId: session.userId, grade, elapsedMs },
    }),
  ]);

  await recordActivity(session.userId, "cards_reviewed", {
    minutes: Math.round(elapsedMs / 60000),
    meta: { cardId: card.id },
  });

  return { state, dueAt: next.dueAt };
});
