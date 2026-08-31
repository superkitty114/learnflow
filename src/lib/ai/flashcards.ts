import { z } from "zod";
import { generateJson } from "./claude";
import { fitToBudget } from "../text";

const CardSchema = z.object({
  front: z.string(),
  back: z.string(),
  hint: z.string().default(""),
  topic: z.string().default(""),
  difficulty: z.number().int().min(1).max(3).default(2),
});

const DeckSchema = z.object({
  title: z.string(),
  description: z.string(),
  cards: z.array(CardSchema).min(1),
});

export type GeneratedDeck = z.infer<typeof DeckSchema>;

const DECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "description", "cards"],
  properties: {
    title: { type: "string" },
    description: { type: "string", description: "One line on what the deck covers." },
    cards: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["front", "back", "hint", "topic", "difficulty"],
        properties: {
          front: {
            type: "string",
            description: "The prompt. A question or a term - never a fill-in-the-blank of a whole sentence.",
          },
          back: {
            type: "string",
            description: "The answer. One idea, stated tightly. Under 40 words wherever possible.",
          },
          hint: { type: "string", description: "A nudge that does not give the answer away. May be empty." },
          topic: { type: "string" },
          difficulty: { type: "integer", minimum: 1, maximum: 3 },
        },
      },
    },
  },
} as const;

const DECK_SYSTEM = `You write flashcards for spaced repetition. The quality bar is the one every serious deck follows: one card, one fact.

RULES
- Atomic. If the back contains "and" joining two independent facts, split it into two cards.
- The front must be answerable without seeing the deck around it. No "What are the three types?" without naming what of.
- The back is the answer alone - no restating the question, no hedging, no "as discussed in the lecture".
- Prefer cards that force retrieval ("Why does X cause Y?") over recognition ("X is associated with?").
- For a process or list, write one card per step or item plus a single card for the count and ordering.
- For formulas: one card asking for the formula, one asking what each symbol means, one asking when it applies.
- Never write a card whose answer is not in the source material.
- Vary phrasing across cards so the deck does not become a rhythm the student games.`;

export async function generateFlashcards(input: {
  title: string;
  text: string;
  count: number;
  focusTopics?: string[];
  existingFronts?: string[];
}) {
  return generateJson({
    system: DECK_SYSTEM,
    prompt: [
      `Write about ${input.count} flashcards covering this material. Prioritise what a student must recall cold; skip trivia.`,
      input.focusTopics?.length ? `Weight the deck toward: ${input.focusTopics.join("; ")}.` : null,
      input.existingFronts?.length
        ? `These cards already exist - do not duplicate them:\n${input.existingFronts.slice(0, 60).map((f) => `- ${f}`).join("\n")}`
        : null,
      "",
      `Title: ${input.title}`,
      "",
      "MATERIAL",
      "--------",
      fitToBudget(input.text, 200_000),
    ]
      .filter(Boolean)
      .join("\n"),
    schema: DECK_SCHEMA as unknown as Record<string, unknown>,
    validator: DeckSchema,
    maxTokens: 48000,
    effort: "high",
  });
}

// --- Grading typed answers in "write" mode ----------------------------------

const WriteGradeSchema = z.object({
  correct: z.boolean(),
  closeness: z.number().min(0).max(1),
  feedback: z.string(),
});

const WRITE_GRADE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["correct", "closeness", "feedback"],
  properties: {
    correct: { type: "boolean", description: "True when the answer shows the student knew the card." },
    closeness: { type: "number", minimum: 0, maximum: 1 },
    feedback: { type: "string", description: "One short sentence to the student." },
  },
} as const;

export async function gradeWrittenCard(input: { front: string; back: string; answer: string }) {
  return generateJson({
    system:
      "You check a typed flashcard answer. Mark it correct when the student clearly knew the fact, regardless of wording, word order, synonyms, abbreviation or spelling. Mark it incorrect when a key element is missing, wrong, or so vague it could describe anything. One sentence of feedback, addressed to the student.",
    prompt: `Card front: ${input.front}\nExpected answer: ${input.back}\nStudent typed: ${input.answer || "(nothing)"}`,
    schema: WRITE_GRADE_SCHEMA as unknown as Record<string, unknown>,
    validator: WriteGradeSchema,
    maxTokens: 2000,
    effort: "low",
  });
}
