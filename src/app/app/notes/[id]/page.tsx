import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { NoteWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = await prisma.note.findUnique({ where: { id }, select: { title: true } });
  return { title: note?.title ?? "Note" };
}

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const note = await prisma.note.findFirst({
    where: { id, userId: user.id },
    include: {
      course: { select: { id: true, name: true, color: true } },
      keyTerms: { orderBy: [{ importance: "desc" }, { term: "asc" }] },
      sources: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          kind: true,
          filename: true,
          mimeType: true,
          sizeBytes: true,
          durationSec: true,
          pageCount: true,
          status: true,
          error: true,
          provider: true,
          extractedText: true,
        },
      },
      decks: { select: { id: true, title: true, _count: { select: { cards: true } } } },
      quizzes: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          mode: true,
          createdAt: true,
          _count: { select: { questions: true } },
          attempts: {
            where: { submittedAt: { not: null } },
            orderBy: { submittedAt: "desc" },
            take: 1,
            select: { score: true, maxScore: true },
          },
        },
      },
      videos: {
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, status: true, progress: true, _count: { select: { scenes: true } } },
      },
    },
  });

  if (!note) notFound();

  const courses = await prisma.course.findMany({
    where: { userId: user.id },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  const dueByDeck = await prisma.flashcard.groupBy({
    by: ["deckId"],
    where: { userId: user.id, deckId: { in: note.decks.map((d) => d.id) }, state: { dueAt: { lte: new Date() } } },
    _count: { _all: true },
  });

  return (
    <NoteWorkspace
      note={{
        id: note.id,
        title: note.title,
        rawText: note.rawText,
        enhanced: note.enhanced,
        summary: note.summary,
        status: note.status,
        tags: note.tags,
        wordCount: note.wordCount,
        courseId: note.courseId,
        courseName: note.course?.name ?? null,
        updatedAt: note.updatedAt.toISOString(),
      }}
      keyTerms={note.keyTerms}
      sources={note.sources}
      decks={note.decks.map((deck) => ({
        ...deck,
        due: dueByDeck.find((d) => d.deckId === deck.id)?._count._all ?? 0,
      }))}
      quizzes={note.quizzes.map((quiz) => ({
        id: quiz.id,
        title: quiz.title,
        mode: quiz.mode,
        questionCount: quiz._count.questions,
        lastScore: quiz.attempts[0]
          ? Math.round((quiz.attempts[0].score / Math.max(1, quiz.attempts[0].maxScore)) * 100)
          : null,
      }))}
      videos={note.videos.map((video) => ({
        id: video.id,
        title: video.title,
        status: video.status,
        progress: video.progress,
        sceneCount: video._count.scenes,
      }))}
      courses={courses}
      setup={integrations()}
    />
  );
}
