import { prisma } from "./prisma";
import { chunkText, wordCount } from "./text";

/** Rebuilds a note's retrieval index. Called whenever its text changes. */
export async function reindexNote(noteId: string) {
  const note = await prisma.note.findUnique({
    where: { id: noteId },
    select: { id: true, enhanced: true, rawText: true },
  });
  if (!note) return 0;

  const body = note.enhanced?.trim() || note.rawText;
  const chunks = chunkText(body);

  await prisma.$transaction([
    prisma.noteChunk.deleteMany({ where: { noteId } }),
    prisma.noteChunk.createMany({
      data: chunks.map((chunk) => ({
        noteId,
        index: chunk.index,
        heading: chunk.heading,
        text: chunk.text,
        tokens: chunk.tokens,
      })),
    }),
    prisma.note.update({ where: { id: noteId }, data: { wordCount: wordCount(body) } }),
  ]);

  return chunks.length;
}

/** The text every AI feature reads: the polished version when it exists,
 *  otherwise whatever raw material we have. */
export function studyText(note: { enhanced: string | null; rawText: string }) {
  return note.enhanced?.trim() || note.rawText;
}

/** Rolls a graded question into the user's per-topic mastery, weighting recent
 *  results more heavily so improvement shows up quickly. */
export async function updateMastery(
  userId: string,
  entries: { topic: string; noteId: string | null; courseId: string | null; correct: boolean }[],
) {
  const byTopic = new Map<string, { topic: string; noteId: string | null; courseId: string | null; correct: number; total: number }>();

  for (const entry of entries) {
    const topic = entry.topic.trim();
    if (!topic) continue;
    const key = `${entry.noteId ?? "-"}::${topic.toLowerCase()}`;
    const bucket = byTopic.get(key) ?? {
      topic,
      noteId: entry.noteId,
      courseId: entry.courseId,
      correct: 0,
      total: 0,
    };
    bucket.correct += entry.correct ? 1 : 0;
    bucket.total += 1;
    byTopic.set(key, bucket);
  }

  for (const bucket of byTopic.values()) {
    const existing = await prisma.topicMastery.findFirst({
      where: { userId, noteId: bucket.noteId, topic: bucket.topic },
    });

    const sessionRate = bucket.correct / bucket.total;
    const mastery = existing
      ? Number((existing.mastery * 0.6 + sessionRate * 0.4).toFixed(4))
      : Number(sessionRate.toFixed(4));

    if (existing) {
      await prisma.topicMastery.update({
        where: { id: existing.id },
        data: {
          correct: existing.correct + bucket.correct,
          attempts: existing.attempts + bucket.total,
          mastery,
          lastSeenAt: new Date(),
        },
      });
    } else {
      await prisma.topicMastery.create({
        data: {
          userId,
          noteId: bucket.noteId,
          courseId: bucket.courseId,
          topic: bucket.topic,
          correct: bucket.correct,
          attempts: bucket.total,
          mastery,
        },
      });
    }
  }
}

export async function weakTopics(userId: string, noteId: string | null, limit = 6) {
  const rows = await prisma.topicMastery.findMany({
    where: { userId, ...(noteId ? { noteId } : {}), attempts: { gte: 1 } },
    orderBy: [{ mastery: "asc" }, { lastSeenAt: "asc" }],
    take: limit,
  });
  return rows.filter((row) => row.mastery < 0.8).map((row) => row.topic);
}
