import { prisma } from "@/lib/prisma";
import { route } from "@/lib/api";
import { search, bestQuote, type Doc } from "@/lib/retrieval";

/** Full-library search: matches note titles, summaries and passage bodies. */
export const GET = route(async ({ session, req }) => {
  const query = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (query.length < 2) return { results: [] };

  const chunks = await prisma.noteChunk.findMany({
    where: { note: { userId: session.userId, archived: false } },
    select: {
      id: true,
      index: true,
      heading: true,
      text: true,
      note: { select: { id: true, title: true, summary: true, course: { select: { name: true, color: true } } } },
    },
    take: 5000,
  });

  const docs: Doc[] = chunks.map((chunk) => ({
    id: chunk.id,
    text: `${chunk.note.title}\n${chunk.heading}\n${chunk.text}`,
    meta: chunk,
  }));

  const hits = search(query, docs, 24);

  // Collapse to one result per note, keeping its strongest passage.
  const byNote = new Map<string, { noteId: string; title: string; course: string | null; color: string | null; score: number; quote: string; heading: string }>();
  for (const hit of hits) {
    const meta = hit.meta as (typeof chunks)[number];
    const existing = byNote.get(meta.note.id);
    if (existing && existing.score >= hit.score) continue;
    byNote.set(meta.note.id, {
      noteId: meta.note.id,
      title: meta.note.title,
      course: meta.note.course?.name ?? null,
      color: meta.note.course?.color ?? null,
      score: hit.score,
      quote: bestQuote(query, meta.text),
      heading: meta.heading,
    });
  }

  return { results: [...byNote.values()].sort((a, b) => b.score - a.score).slice(0, 12) };
});
