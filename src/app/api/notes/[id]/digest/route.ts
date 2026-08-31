import { prisma } from "@/lib/prisma";
import { route, ownedNote, HttpError } from "@/lib/api";
import { buildDigest } from "@/lib/ai/notes";
import { studyText, reindexNote } from "@/lib/notes";
import { recordActivity } from "@/lib/gamify";

/** Derives the summary, outline, key terms and tags for a note. */
export const POST = route(async ({ session, params }) => {
  const note = await ownedNote(session.userId, params.id);
  const text = studyText(note);
  if (!text.trim()) throw new HttpError(400, "This note is empty.");

  const course = note.courseId
    ? await prisma.course.findUnique({ where: { id: note.courseId }, select: { name: true } })
    : null;

  const digest = await buildDigest({ title: note.title, text, courseName: course?.name ?? null });

  await prisma.$transaction([
    prisma.keyTerm.deleteMany({ where: { noteId: note.id } }),
    prisma.keyTerm.createMany({
      data: digest.keyTerms.map((term) => ({
        noteId: note.id,
        term: term.term,
        definition: term.definition,
        importance: term.importance,
      })),
    }),
    prisma.note.update({
      where: { id: note.id },
      data: {
        summary: digest.summary,
        outline: JSON.stringify(digest.outline),
        tags: digest.tags.join(","),
        status: "READY",
        // Keep a title the student chose; only fill in a placeholder one.
        ...(/^untitled/i.test(note.title) ? { title: digest.suggestedTitle } : {}),
      },
    }),
  ]);

  await reindexNote(note.id);
  await recordActivity(session.userId, "note_enhanced", { meta: { noteId: note.id } });

  return { digest };
});
