import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedNote, HttpError } from "@/lib/api";
import { generateQuiz, QUESTION_TYPES } from "@/lib/ai/quiz";
import { studyText, weakTopics } from "@/lib/notes";

const Create = z.object({
  noteId: z.string().cuid(),
  count: z.number().int().min(3).max(50).default(12),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]).default("mixed"),
  mode: z.enum(["PRACTICE", "EXAM", "ADAPTIVE", "WEAK_AREAS"]).default("PRACTICE"),
  types: z.array(z.enum(QUESTION_TYPES)).min(1).default(["MCQ", "TF", "SHORT"]),
  timeLimitMinutes: z.number().int().min(1).max(240).nullable().default(null),
});

export const GET = route(async ({ session, req }) => {
  const noteId = new URL(req.url).searchParams.get("noteId");
  const quizzes = await prisma.quiz.findMany({
    where: { userId: session.userId, ...(noteId ? { noteId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      _count: { select: { questions: true, attempts: true } },
      note: { select: { id: true, title: true } },
      attempts: {
        where: { submittedAt: { not: null } },
        orderBy: { submittedAt: "desc" },
        take: 1,
        select: { score: true, maxScore: true, submittedAt: true },
      },
    },
  });
  return { quizzes };
});

export const POST = route(async ({ session, req }) => {
  const body = await parseBody(req, Create);
  const note = await ownedNote(session.userId, body.noteId);
  const text = studyText(note);

  if (text.trim().length < 200) {
    throw new HttpError(400, "There isn't enough material here yet to write a fair test.");
  }

  const course = note.courseId
    ? await prisma.course.findUnique({ where: { id: note.courseId }, select: { name: true } })
    : null;

  // A targeted retake needs to know what the student is weak at and what has
  // already been asked, so the new set isn't a reshuffle of the old one.
  const focusTopics = body.mode === "WEAK_AREAS" ? await weakTopics(session.userId, note.id) : [];
  if (body.mode === "WEAK_AREAS" && !focusTopics.length) {
    throw new HttpError(
      400,
      "No weak areas identified yet - take a practice quiz first and LearnFlow will target what you miss.",
    );
  }

  const previous = await prisma.question.findMany({
    where: { quiz: { userId: session.userId, noteId: note.id } },
    select: { prompt: true },
    take: 60,
    orderBy: { id: "desc" },
  });

  const generated = await generateQuiz({
    title: note.title,
    text,
    courseName: course?.name ?? null,
    count: body.count,
    difficulty: body.difficulty,
    types: body.types,
    mode: body.mode,
    focusTopics,
    avoidPrompts: previous.map((q) => q.prompt),
  });

  const quiz = await prisma.quiz.create({
    data: {
      userId: session.userId,
      noteId: note.id,
      courseId: note.courseId,
      title: generated.title,
      instructions: generated.instructions,
      mode: body.mode,
      difficulty: body.difficulty,
      timeLimitSec: body.timeLimitMinutes ? body.timeLimitMinutes * 60 : null,
      questions: {
        create: generated.questions.map((question, index) => ({
          index,
          type: question.type,
          prompt: question.prompt,
          options: JSON.stringify(question.options),
          correct: JSON.stringify(
            isChoice(question.type) ? question.correctIndices : question.modelAnswer,
          ),
          explanation: question.explanation,
          rubric: question.rubric,
          topic: question.topic,
          bloom: question.bloom,
          difficulty: question.difficulty,
          points: question.points,
          sourceQuote: question.sourceQuote || null,
        })),
      },
    },
    include: { _count: { select: { questions: true } } },
  });

  return { quiz };
});

function isChoice(type: string) {
  return type === "MCQ" || type === "MULTI" || type === "TF";
}
