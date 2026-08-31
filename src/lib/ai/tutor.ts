import type Anthropic from "@anthropic-ai/sdk";
import { streamText } from "./claude";
import { bestQuote, search, type Doc } from "../retrieval";

export type RetrievedPassage = {
  noteId: string;
  noteTitle: string;
  chunkIndex: number;
  heading: string;
  text: string;
  quote: string;
};

const TUTOR_SYSTEM = `You are LearnFlow's study tutor. The student is revising their own course notes and you have the relevant passages in front of you.

HOW YOU TEACH
- Answer from the supplied passages first. Cite them inline as [1], [2] matching the numbered passages, on the specific claim they support.
- When the notes do not cover something, say so plainly - "your notes don't cover this, but generally..." - and then answer from your own knowledge. Never blur the two.
- Start with the direct answer, then unpack it. Do not open with a restatement of the question.
- Use the student's own course vocabulary; if their notes call it a "reaction coordinate", so do you.
- Where a worked example, a small table or a short derivation would land better than prose, use one.
- When the student is clearly preparing for an exam, end by naming the one thing they should be able to do next, or ask them a checking question.
- If they get something wrong, correct it directly and kindly, and explain why the mistake is tempting.

Be concise by default and expand when the question deserves it. Never pad, never flatter, never say "great question".`;

export function tutorStream(input: {
  question: string;
  passages: RetrievedPassage[];
  history: { role: "user" | "assistant"; content: string }[];
  noteTitle?: string | null;
  courseName?: string | null;
}) {
  const context = input.passages.length
    ? input.passages
        .map(
          (p, i) =>
            `[${i + 1}] ${p.noteTitle}${p.heading ? ` — ${p.heading}` : ""}\n${p.text}`,
        )
        .join("\n\n")
    : "(no matching passages found in the student's notes)";

  const messages: Anthropic.MessageParam[] = [
    ...input.history.slice(-12).map((m) => ({ role: m.role, content: m.content }) as Anthropic.MessageParam),
    {
      role: "user",
      content: `PASSAGES FROM MY NOTES\n----------------------\n${context}\n\n---\n\n${input.question}`,
    },
  ];

  return streamText({
    system: `${TUTOR_SYSTEM}\n\nContext: ${input.courseName ? `course "${input.courseName}"` : "no course set"}${
      input.noteTitle ? `, note "${input.noteTitle}"` : ""
    }.`,
    messages,
    maxTokens: 32000,
    effort: "high",
  });
}

/** Picks the passages to put in front of the model for a given question. */
export function retrievePassages(
  question: string,
  chunks: { id: string; noteId: string; noteTitle: string; index: number; heading: string; text: string }[],
  limit = 6,
): RetrievedPassage[] {
  const docs: Doc[] = chunks.map((c) => ({ id: c.id, text: `${c.heading}\n${c.text}`, meta: c }));
  return search(question, docs, limit).map((hit) => {
    const meta = hit.meta as (typeof chunks)[number];
    return {
      noteId: meta.noteId,
      noteTitle: meta.noteTitle,
      chunkIndex: meta.index,
      heading: meta.heading,
      text: meta.text,
      quote: bestQuote(question, meta.text),
    };
  });
}
