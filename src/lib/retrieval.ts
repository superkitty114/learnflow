/**
 * BM25 ranking over note chunks. Deliberately dependency-free: it runs against
 * the user's own notes (a few thousand chunks at most), needs no embedding
 * provider or vector database, and keeps every study document on your own
 * infrastructure.
 */

export type Doc = { id: string; text: string; meta?: Record<string, unknown> };
export type Ranked = Doc & { score: number };

const STOP = new Set(
  ("a an and are as at be but by for from has have he her his i in is it its of on or she that the their then there these they this to was were what when where which who will with you your".split(
    " ",
  )),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ""))
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

/** Light suffix stripping - enough to match "derivative"/"derivatives". */
function stem(word: string) {
  if (word.length <= 4) return word;
  for (const suffix of ["ations", "ation", "ingly", "edly", "ies", "ing", "ers", "er", "ed", "es", "s"]) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 3) {
      return word.slice(0, word.length - suffix.length);
    }
  }
  return word;
}

export function search(query: string, docs: Doc[], limit = 6): Ranked[] {
  const queryTerms = tokenize(query);
  if (!queryTerms.length || !docs.length) return [];

  const k1 = 1.5;
  const b = 0.75;
  const tokenized = docs.map((doc) => ({ doc, terms: tokenize(doc.text) }));
  const avgLen = tokenized.reduce((sum, d) => sum + d.terms.length, 0) / tokenized.length || 1;

  const df = new Map<string, number>();
  for (const { terms } of tokenized) {
    for (const term of new Set(terms)) df.set(term, (df.get(term) ?? 0) + 1);
  }

  const scored = tokenized.map(({ doc, terms }) => {
    const freq = new Map<string, number>();
    for (const term of terms) freq.set(term, (freq.get(term) ?? 0) + 1);

    let score = 0;
    for (const term of queryTerms) {
      const f = freq.get(term);
      if (!f) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * terms.length) / avgLen)));
    }
    return { ...doc, score };
  });

  return scored
    .filter((d) => d.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, limit);
}

/** Highlights the sentence in a chunk that best answers the query, so a
 *  citation can quote a line rather than a wall of text. */
export function bestQuote(query: string, text: string, maxChars = 240) {
  const queryTerms = new Set(tokenize(query));
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 20);
  if (!sentences.length) return text.slice(0, maxChars);

  let best = sentences[0];
  let bestScore = -1;
  for (const sentence of sentences) {
    const score = tokenize(sentence).filter((t) => queryTerms.has(t)).length;
    if (score > bestScore) {
      bestScore = score;
      best = sentence;
    }
  }
  return best.length > maxChars ? `${best.slice(0, maxChars).trim()}…` : best.trim();
}
