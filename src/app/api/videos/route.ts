import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedNote, HttpError } from "@/lib/api";
import { planTopics } from "@/lib/ai/storyboard";
import { studyText } from "@/lib/notes";
import { fitToBudget } from "@/lib/text";

export const maxDuration = 300;

const Create = z.object({
  noteId: z.string().cuid(),
  targetMinutes: z.number().min(0.5).max(15).default(3),
  style: z.string().max(200).default("clean 3D explainer, soft studio lighting, deep indigo background, luminous violet and cyan accents, crisp sans-serif labels"),
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]).default("16:9"),
  audience: z.string().max(120).default("undergraduate"),
});

export const GET = route(async ({ session, req }) => {
  const noteId = new URL(req.url).searchParams.get("noteId");
  const projects = await prisma.videoProject.findMany({
    where: { userId: session.userId, ...(noteId ? { noteId } : {}) },
    orderBy: { createdAt: "desc" },
    include: {
      note: { select: { id: true, title: true } },
      _count: { select: { scenes: true, topics: true } },
    },
  });
  return { projects };
});

/**
 * Stage 1 of the explainer pipeline: split the note into teachable topics.
 * Nothing is rendered here - the student reviews the plan first.
 */
export const POST = route(async ({ session, req }) => {
  const body = await parseBody(req, Create);
  const note = await ownedNote(session.userId, body.noteId);
  const text = studyText(note);

  if (text.trim().length < 300) {
    throw new HttpError(400, "There isn't enough material here to build an explainer yet.");
  }

  const targetSeconds = Math.round(body.targetMinutes * 60);

  const plan = await planTopics({
    title: note.title,
    text,
    targetSeconds,
    audience: body.audience,
  });

  const project = await prisma.videoProject.create({
    data: {
      userId: session.userId,
      noteId: note.id,
      title: plan.videoTitle,
      status: "PLANNING",
      style: body.style,
      aspectRatio: body.aspectRatio,
      targetSeconds,
      audience: body.audience,
      narrationScript: plan.throughLine,
      topics: {
        create: plan.topics.map((topic, index) => ({
          index,
          title: topic.title,
          summary: topic.summary,
          learningObjective: topic.learningObjective,
          keyPoints: JSON.stringify(topic.keyPoints),
        })),
      },
    },
    include: { topics: { orderBy: { index: "asc" } } },
  });

  return {
    project,
    throughLine: plan.throughLine,
    suggestedSeconds: plan.topics.map((t) => t.suggestedSeconds),
    notesExcerpt: fitToBudget(text, 400),
  };
});
