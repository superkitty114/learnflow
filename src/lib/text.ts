/** Text utilities shared by ingestion, retrieval and the AI prompts. */

export function wordCount(text: string) {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

export function estimateTokens(text: string) {
  // Deliberately rough: ~4 characters per token is close enough for budgeting.
  return Math.ceil(text.length / 4);
}

export function normalizeWhitespace(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type Chunk = { index: number; heading: string; text: string; tokens: number };

/**
 * Splits a document into retrieval chunks, preferring markdown headings and
 * then paragraph boundaries so a citation lands on a coherent passage.
 */
export function chunkText(text: string, targetChars = 1400, overlapChars = 180): Chunk[] {
  const clean = normalizeWhitespace(text);
  if (!clean) return [];

  const sections: { heading: string; body: string }[] = [];
  let heading = "";
  let buffer: string[] = [];

  for (const line of clean.split("\n")) {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match) {
      if (buffer.join("\n").trim()) sections.push({ heading, body: buffer.join("\n") });
      heading = match[2].trim();
      buffer = [];
    } else {
      buffer.push(line);
    }
  }
  if (buffer.join("\n").trim()) sections.push({ heading, body: buffer.join("\n") });
  if (!sections.length) sections.push({ heading: "", body: clean });

  const chunks: Chunk[] = [];
  for (const section of sections) {
    const paragraphs = section.body.split(/\n{2,}/).filter((p) => p.trim());
    let current = "";
    const flush = () => {
      const t = current.trim();
      if (t) {
        chunks.push({ index: chunks.length, heading: section.heading, text: t, tokens: estimateTokens(t) });
      }
      current = "";
    };
    for (const paragraph of paragraphs) {
      if (paragraph.length > targetChars) {
        flush();
        for (const sentence of splitSentences(paragraph)) {
          if (current.length + sentence.length > targetChars) {
            const tail = current.slice(-overlapChars);
            flush();
            current = tail;
          }
          current += (current ? " " : "") + sentence;
        }
        flush();
        continue;
      }
      if (current.length + paragraph.length > targetChars) {
        const tail = current.slice(-overlapChars);
        flush();
        current = tail;
      }
      current += (current ? "\n\n" : "") + paragraph;
    }
    flush();
  }
  return chunks.map((c, i) => ({ ...c, index: i }));
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Trims source material to fit a prompt budget, keeping the head and tail
 *  (openings and conclusions carry the most exam-relevant content). */
export function fitToBudget(text: string, maxChars: number) {
  if (text.length <= maxChars) return text;
  const head = Math.floor(maxChars * 0.65);
  const tail = maxChars - head - 60;
  return `${text.slice(0, head)}\n\n[... middle section omitted for length ...]\n\n${text.slice(-tail)}`;
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export function formatTimestamp(ms: number) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
