import { prisma } from "@/lib/prisma";
import { route, ownedQuiz } from "@/lib/api";

export const GET = route(async ({ session, req, params }) => {
  await ownedQuiz(session.userId, params.id);
  // Answers are withheld while taking the quiz and included after submission.
  const withAnswers = new URL(req.url).searchParams.get("withAnswers") === "true";

  const quiz = await prisma.quiz.findUnique({
    where: { id: params.id },
    include: {
      note: { select: { id: true, title: true } },
      questions: {
        orderBy: { index: "asc" },
        select: {
          id: true,
          index: true,
          type: true,
          prompt: true,
          options: true,
          points: true,
          topic: true,
          bloom: true,
          difficulty: true,
          ...(withAnswers
            ? { correct: true, explanation: true, rubric: true, sourceQuote: true }
            : {}),
        },
      },
      attempts: {
        where: { userId: session.userId },
        orderBy: { startedAt: "desc" },
        select: { id: true, score: true, maxScore: true, startedAt: true, submittedAt: true },
      },
    },
  });

  return { quiz };
});

export const DELETE = route(async ({ session, params }) => {
  await ownedQuiz(session.userId, params.id);
  await prisma.quiz.delete({ where: { id: params.id } });
  return { ok: true };
});
