import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody } from "@/lib/api";
import { reindexNote } from "@/lib/notes";
import { recordActivity } from "@/lib/gamify";
import { wordCount } from "@/lib/text";

const Create = z.object({
  title: z.string().trim().min(1).max(200).default("Untitled note"),
  courseId: z.string().cuid().nullable().optional(),
  rawText: z.string().default(""),
  sourceType: z.enum(["AUDIO", "DOCUMENT", "MANUAL", "MIXED"]).default("MANUAL"),
});

export const GET = route(async ({ session, req }) => {
  const url = new URL(req.url);
  const courseId = url.searchParams.get("courseId");
  const archived = url.searchParams.get("archived") === "true";

  const notes = await prisma.note.findMany({
    where: { userId: session.userId, archived, ...(courseId ? { courseId } : {}) },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: {
      id: true,
      title: true,
      summary: true,
      status: true,
      sourceType: true,
      tags: true,
      wordCount: true,
      updatedAt: true,
      createdAt: true,
      course: { select: { id: true, name: true, color: true } },
      _count: { select: { quizzes: true, decks: true, videos: true, sources: true } },
    },
  });
  return { notes };
});

export const POST = route(async ({ session, req }) => {
  const data = await parseBody(req, Create);

  const note = await prisma.note.create({
    data: {
      userId: session.userId,
      courseId: data.courseId ?? null,
      title: data.title,
      rawText: data.rawText,
      sourceType: data.sourceType,
      wordCount: wordCount(data.rawText),
    },
  });

  if (data.rawText.trim()) await reindexNote(note.id);
  await recordActivity(session.userId, "note_created", { meta: { noteId: note.id } });

  return { note };
});
