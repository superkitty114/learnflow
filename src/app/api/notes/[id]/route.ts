import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedNote } from "@/lib/api";
import { reindexNote } from "@/lib/notes";
import { wordCount } from "@/lib/text";

const Update = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  courseId: z.string().cuid().nullable().optional(),
  rawText: z.string().optional(),
  enhanced: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  tags: z.string().max(300).optional(),
  archived: z.boolean().optional(),
});

export const GET = route(async ({ session, params }) => {
  await ownedNote(session.userId, params.id);
  const note = await prisma.note.findUnique({
    where: { id: params.id },
    include: {
      course: true,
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
          createdAt: true,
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
          _count: { select: { questions: true, attempts: true } },
        },
      },
      videos: {
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, status: true, progress: true, createdAt: true },
      },
    },
  });
  return { note };
});

export const PATCH = route(async ({ session, req, params }) => {
  await ownedNote(session.userId, params.id);
  const data = await parseBody(req, Update);

  const note = await prisma.note.update({
    where: { id: params.id },
    data: {
      ...data,
      ...(data.rawText !== undefined || data.enhanced !== undefined
        ? { wordCount: wordCount(data.enhanced ?? data.rawText ?? "") }
        : {}),
    },
  });

  if (data.rawText !== undefined || data.enhanced !== undefined) await reindexNote(note.id);
  return { note };
});

export const DELETE = route(async ({ session, params }) => {
  await ownedNote(session.userId, params.id);
  await prisma.note.delete({ where: { id: params.id } });
  return { ok: true };
});
