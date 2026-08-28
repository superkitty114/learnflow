import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";
import { retrievePassages, tutorStream } from "@/lib/ai/tutor";

const Body = z.object({
  question: z.string().trim().min(1).max(4000),
  threadId: z.string().cuid().nullable().default(null),
  noteId: z.string().cuid().nullable().default(null),
  courseId: z.string().cuid().nullable().default(null),
});

export const maxDuration = 300;

/**
 * Answers a question against the student's own notes. Retrieval is BM25 over
 * their note chunks - no embedding provider, no vector store, and their notes
 * never leave this deployment except as prompt context for the answer itself.
 */
export const POST = route(async ({ session, req }) => {
  const body = await parseBody(req, Body);

  let thread = body.threadId
    ? await prisma.chatThread.findFirst({ where: { id: body.threadId, userId: session.userId } })
    : null;

  if (body.threadId && !thread) throw new HttpError(404, "Conversation not found");

  if (!thread) {
    thread = await prisma.chatThread.create({
      data: {
        userId: session.userId,
        noteId: body.noteId,
        courseId: body.courseId,
        title: body.question.slice(0, 70),
      },
    });
  }

  // Scope retrieval as tightly as the student asked for: one note, one course,
  // or everything they have.
  const chunks = await prisma.noteChunk.findMany({
    where: {
      note: {
        userId: session.userId,
        archived: false,
        ...(thread.noteId ? { id: thread.noteId } : {}),
        ...(thread.courseId && !thread.noteId ? { courseId: thread.courseId } : {}),
      },
    },
    select: {
      id: true,
      noteId: true,
      index: true,
      heading: true,
      text: true,
      note: { select: { title: true } },
    },
    take: 4000,
  });

  const passages = retrievePassages(
    body.question,
    chunks.map((chunk) => ({
      id: chunk.id,
      noteId: chunk.noteId,
      noteTitle: chunk.note.title,
      index: chunk.index,
      heading: chunk.heading,
      text: chunk.text,
    })),
  );

  const history = await prisma.chatMessage.findMany({
    where: { threadId: thread.id },
    orderBy: { createdAt: "asc" },
    take: 20,
    select: { role: true, content: true },
  });

  const [note, course] = await Promise.all([
    thread.noteId
      ? prisma.note.findUnique({ where: { id: thread.noteId }, select: { title: true } })
      : null,
    thread.courseId
      ? prisma.course.findUnique({ where: { id: thread.courseId }, select: { name: true } })
      : null,
  ]);

  await prisma.chatMessage.create({
    data: { threadId: thread.id, role: "user", content: body.question },
  });

  const source = tutorStream({
    question: body.question,
    passages,
    history: history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    noteTitle: note?.title ?? null,
    courseName: course?.name ?? null,
  });

  const threadId = thread.id;
  const citations = passages.map((p) => ({
    noteId: p.noteId,
    noteTitle: p.noteTitle,
    chunkIndex: p.chunkIndex,
    heading: p.heading,
    quote: p.quote,
  }));

  // Tee the stream: the browser renders it live while we persist the finished
  // reply, so reloading the conversation shows exactly what was said.
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = source.getReader();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(
        encoder.encode(`${JSON.stringify({ type: "meta", threadId, citations })}\n`),
      );

      let buffer = "";
      let answer = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const event = JSON.parse(line);
              if (event.type === "done" && typeof event.text === "string") answer = event.text;
            } catch {
              // A partial line - the next chunk completes it.
            }
          }
        }
      } finally {
        controller.close();
        if (answer.trim()) {
          await prisma.chatMessage.create({
            data: {
              threadId,
              role: "assistant",
              content: answer,
              citations: JSON.stringify(citations),
            },
          });
          await prisma.chatThread.update({
            where: { id: threadId },
            data: { updatedAt: new Date() },
          });
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
