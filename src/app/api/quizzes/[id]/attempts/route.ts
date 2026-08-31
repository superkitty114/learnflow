import { prisma } from "@/lib/prisma";
import { route, ownedQuiz } from "@/lib/api";

/** Starts a timed attempt. The server records the start time so a client-side
 *  clock cannot be tampered with to buy extra minutes on an exam. */
export const POST = route(async ({ session, params }) => {
  const quiz = await ownedQuiz(session.userId, params.id);
  const questions = await prisma.question.findMany({
    where: { quizId: quiz.id },
    select: { points: true },
  });

  const attempt = await prisma.quizAttempt.create({
    data: {
      quizId: quiz.id,
      userId: session.userId,
      maxScore: questions.reduce((sum, q) => sum + q.points, 0),
    },
  });

  return { attempt, timeLimitSec: quiz.timeLimitSec };
});
