import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedNote, HttpError } from "@/lib/api";
import { enhanceNoteStream } from "@/lib/ai/notes";

const Body = z.object({ instructions: z.string().max(2000).optional() });

/**
 * Streams the polished note back token by token. The client persists the final
 * text with PATCH /api/notes/[id], so a dropped connection costs nothing but a
 * retry - we never half-write the note.
 */
export const POST = route(async ({ session, req, params }) => {
  const note = await ownedNote(session.userId, params.id);
  const { instructions } = await parseBody(req, Body);

  if (!note.rawText.trim()) {
    throw new HttpError(
      400,
      "There's nothing to clean up yet. Record a lecture, upload a document, or type some notes first.",
    );
  }

  const course = note.courseId
    ? await prisma.course.findUnique({ where: { id: note.courseId }, select: { name: true } })
    : null;

  await prisma.note.update({ where: { id: note.id }, data: { status: "ENHANCING" } });

  const stream = enhanceNoteStream({
    title: note.title,
    rawText: note.rawText,
    courseName: course?.name ?? null,
    extraInstructions: instructions,
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
