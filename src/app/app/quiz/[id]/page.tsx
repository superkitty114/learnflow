import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { QuizRunner } from "./runner";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quiz = await prisma.quiz.findUnique({ where: { id }, select: { title: true } });
  return { title: quiz?.title ?? "Quiz" };
}

export default async function QuizPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const quiz = await prisma.quiz.findFirst({
    where: { id, userId: user.id },
    include: {
      note: { select: { id: true, title: true } },
      questions: {
        orderBy: { index: "asc" },
        select: { id: true, index: true, type: true, prompt: true, options: true, points: true, topic: true },
      },
      attempts: {
        where: { submittedAt: { not: null } },
        orderBy: { submittedAt: "desc" },
        take: 5,
        select: { id: true, score: true, maxScore: true, submittedAt: true, durationSec: true },
      },
    },
  });

  if (!quiz) notFound();

  return (
    <QuizRunner
      quiz={{
        id: quiz.id,
        title: quiz.title,
        instructions: quiz.instructions,
        mode: quiz.mode,
        timeLimitSec: quiz.timeLimitSec,
        noteId: quiz.noteId,
        noteTitle: quiz.note?.title ?? null,
      }}
      questions={quiz.questions.map((question) => ({
        id: question.id,
        index: question.index,
        type: question.type,
        prompt: question.prompt,
        options: safeParse<string[]>(question.options, []),
        points: question.points,
        topic: question.topic,
      }))}
      history={quiz.attempts.map((attempt) => ({
        id: attempt.id,
        percent: attempt.maxScore ? Math.round((attempt.score / attempt.maxScore) * 100) : 0,
        submittedAt: attempt.submittedAt!.toISOString(),
        durationSec: attempt.durationSec,
      }))}
    />
  );
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
