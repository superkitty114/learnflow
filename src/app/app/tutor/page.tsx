import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { TutorChat } from "./chat";

export const metadata = { title: "Tutor" };
export const dynamic = "force-dynamic";

export default async function TutorPage({
  searchParams,
}: {
  searchParams: Promise<{ note?: string; thread?: string }>;
}) {
  const user = await requireUser();
  const { note: noteParam, thread: threadParam } = await searchParams;

  const [notes, courses, threads, thread] = await Promise.all([
    prisma.note.findMany({
      where: { userId: user.id, archived: false },
      orderBy: { updatedAt: "desc" },
      take: 60,
      select: { id: true, title: true },
    }),
    prisma.course.findMany({
      where: { userId: user.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.chatThread.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: "desc" },
      take: 25,
      select: { id: true, title: true, updatedAt: true, note: { select: { title: true } } },
    }),
    threadParam
      ? prisma.chatThread.findFirst({
          where: { id: threadParam, userId: user.id },
          include: { messages: { orderBy: { createdAt: "asc" } } },
        })
      : null,
  ]);

  return (
    <TutorChat
      notes={notes}
      courses={courses}
      threads={threads.map((t) => ({
        id: t.id,
        title: t.title,
        noteTitle: t.note?.title ?? null,
        updatedAt: t.updatedAt.toISOString(),
      }))}
      initialThread={
        thread
          ? {
              id: thread.id,
              noteId: thread.noteId,
              courseId: thread.courseId,
              messages: thread.messages.map((m) => ({
                role: m.role as "user" | "assistant",
                content: m.content,
                citations: safeParse<any[]>(m.citations, []),
              })),
            }
          : null
      }
      preselectedNoteId={noteParam ?? null}
      enabled={integrations().ai}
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
