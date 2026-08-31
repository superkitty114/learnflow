import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedQuiz, HttpError } from "@/lib/api";
import { gradeWrittenAnswers } from "@/lib/ai/quiz";
import { updateMastery } from "@/lib/notes";
import { recordActivity } from "@/lib/gamify";

export const maxDuration = 300;

const Submit = z.object({
  answers: z.array(
    z.object({
      questionId: z.string().cuid(),
      /** Selected option indices for choice questions. */
      selected: z.array(z.number().int()).default([]),
      /** Typed response for written questions. */
      text: z.string().default(""),
      confidence: z.number().int().min(1).max(3).nullable().default(null),
    }),
  ),
});

const CHOICE_TYPES = new Set(["MCQ", "MULTI", "TF"]);

export const POST = route(async ({ session, req, params }) => {
  const quiz = await ownedQuiz(session.userId, params.id);
  const { answers } = await parseBody(req, Submit);

  const attempt = await prisma.quizAttempt.findFirst({
    where: { id: params.attemptId, quizId: quiz.id, userId: session.userId },
  });
  if (!attempt) throw new HttpError(404, "Attempt not found");
  if (attempt.submittedAt) throw new HttpError(409, "This attempt has already been submitted");

  const questions = await prisma.question.findMany({
    where: { quizId: quiz.id },
    orderBy: { index: "asc" },
  });
  const responses = new Map(answers.map((a) => [a.questionId, a]));

  type Result = {
    question: (typeof questions)[number];
    isCorrect: boolean;
    awarded: number;
    response: string;
    feedback: string | null;
    confidence: number | null;
  };

  const results: Result[] = [];
  const toGrade: {
    index: number;
    prompt: string;
    modelAnswer: string;
    rubric: string;
    maxPoints: number;
    studentAnswer: string;
  }[] = [];

  for (const question of questions) {
    const response = responses.get(question.id);
    const confidence = response?.confidence ?? null;

    if (CHOICE_TYPES.has(question.type)) {
      const correct = new Set(parseIndices(question.correct));
      const selected = new Set(response?.selected ?? []);
      // Multi-select is all-or-nothing: partial credit rewards guessing broadly.
      const isCorrect =
        correct.size === selected.size && [...correct].every((index) => selected.has(index));

      results.push({
        question,
        isCorrect,
        awarded: isCorrect ? question.points : 0,
        response: JSON.stringify([...selected]),
        feedback: null,
        confidence,
      });
    } else {
      const text = (response?.text ?? "").trim();
      toGrade.push({
        index: question.index,
        prompt: question.prompt,
        modelAnswer: parseModelAnswer(question.correct),
        rubric: question.rubric,
        maxPoints: question.points,
        studentAnswer: text,
      });
      results.push({
        question,
        isCorrect: false,
        awarded: 0,
        response: JSON.stringify(text),
        feedback: null,
        confidence,
      });
    }
  }

  // Written answers go to Claude in a single batched call.
  let overall: string | null = null;
  if (toGrade.length) {
    const grading = await gradeWrittenAnswers({ items: toGrade });
    overall = grading.overall;

    for (const grade of grading.grades) {
      const result = results.find((r) => r.question.index === grade.questionIndex);
      if (!result) continue;
      const awarded = Math.max(0, Math.min(result.question.points, grade.awarded));
      result.awarded = awarded;
      result.isCorrect = awarded >= result.question.points * 0.7;
      result.feedback = [
        grade.feedback,
        grade.missedPoints.length ? `Missing: ${grade.missedPoints.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join(" ");
    }
  }

  const score = results.reduce((sum, r) => sum + r.awarded, 0);
  const maxScore = questions.reduce((sum, q) => sum + q.points, 0);
  const durationSec = Math.round((Date.now() - attempt.startedAt.getTime()) / 1000);

  await prisma.$transaction([
    prisma.answer.deleteMany({ where: { attemptId: attempt.id } }),
    prisma.answer.createMany({
      data: results.map((r) => ({
        attemptId: attempt.id,
        questionId: r.question.id,
        response: r.response,
        isCorrect: r.isCorrect,
        pointsAwarded: r.awarded,
        aiFeedback: r.feedback,
        confidence: r.confidence,
      })),
    }),
    prisma.quizAttempt.update({
      where: { id: attempt.id },
      data: { submittedAt: new Date(), score, maxScore, durationSec, feedback: overall },
    }),
  ]);

  await updateMastery(
    session.userId,
    results.map((r) => ({
      topic: r.question.topic,
      noteId: quiz.noteId,
      courseId: quiz.courseId,
      correct: r.isCorrect,
    })),
  );

  await recordActivity(session.userId, "quiz_completed", {
    minutes: Math.round(durationSec / 60),
    meta: { quizId: quiz.id, score, maxScore },
  });

  return {
    score,
    maxScore,
    percent: maxScore ? Math.round((score / maxScore) * 100) : 0,
    durationSec,
    overall,
    results: results.map((r) => ({
      questionId: r.question.id,
      index: r.question.index,
      type: r.question.type,
      prompt: r.question.prompt,
      options: safeParse(r.question.options, [] as string[]),
      correct: CHOICE_TYPES.has(r.question.type)
        ? parseIndices(r.question.correct)
        : parseModelAnswer(r.question.correct),
      explanation: r.question.explanation,
      sourceQuote: r.question.sourceQuote,
      topic: r.question.topic,
      isCorrect: r.isCorrect,
      awarded: r.awarded,
      points: r.question.points,
      response: safeParse<unknown>(r.response, null),
      feedback: r.feedback,
      // Confident-but-wrong is the most valuable signal a student can get.
      miscalibrated: r.confidence === 3 && !r.isCorrect,
    })),
  };
});

function parseIndices(json: string): number[] {
  const parsed = safeParse<unknown>(json, []);
  return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === "number") : [];
}

function parseModelAnswer(json: string): string {
  const parsed = safeParse<unknown>(json, "");
  return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
