import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";
import { gradeWrittenCard } from "@/lib/ai/flashcards";

const Body = z.object({ answer: z.string().max(2000) });

/** "Write" mode: Claude judges a typed answer so a correct paraphrase counts. */
export const POST = route(async ({ session, req, params }) => {
  const { answer } = await parseBody(req, Body);
  const card = await prisma.flashcard.findFirst({
    where: { id: params.id, userId: session.userId },
    select: { front: true, back: true },
  });
  if (!card) throw new HttpError(404, "Card not found");

  // An exact match needs no model call.
  if (normalize(answer) && normalize(answer) === normalize(card.back)) {
    return { correct: true, closeness: 1, feedback: "Exactly right." };
  }

  return gradeWrittenCard({ front: card.front, back: card.back, answer });
});

function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
