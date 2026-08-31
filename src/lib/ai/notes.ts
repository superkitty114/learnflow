import { z } from "zod";
import { generateJson, generateText, streamText } from "./claude";
import { fitToBudget } from "../text";

const SOURCE_BUDGET = 220_000; // characters of source material per request

/**
 * The house style for note cleanup. Two rules matter most for a study tool:
 * every fact from the lecture is preserved, and anything Claude adds on top is
 * visibly labelled so a student never mistakes AI enrichment for what the
 * professor actually said.
 */
export const ENHANCE_SYSTEM = `You are LearnFlow's note editor. You turn messy raw material - live lecture transcripts, half-finished typing, scanned readings - into notes a student can revise from the night before an exam.

HOW YOU REWRITE
- Keep every substantive fact, definition, example, number, name and date from the source. You are reorganising, not summarising: it is a failure to drop content.
- Fix transcription damage: run-on speech, filler words, false starts, repeated phrases, and obvious mishearings of technical terms (infer the intended term from context).
- Impose real structure: "##" for major topics, "###" for sub-topics, short paragraphs, bulleted lists for enumerations, numbered lists for ordered processes, and markdown tables for anything comparative.
- Bold the key terms on first use. Use LaTeX between $ ... $ for inline maths and $$ ... $$ for display equations.
- Preserve anything the lecturer flagged as assessable and surface it under a "### Likely exam material" heading when such signals exist ("this will be on the test", "remember this", "the key thing here").
- Strip pure logistics (room changes, technical difficulties, small talk) unless they carry a deadline or assessment detail, which you move into "### Admin and deadlines".

HOW YOU ADD VALUE
Beyond tidying, add genuinely useful context a strong tutor would supply: a missing definition the lecturer assumed, the intuition behind a formula, a worked micro-example, a common misconception, or how a concept connects to another topic in the same notes.

Every single addition MUST be wrapped in this exact callout form, on its own line:

> **Added by LearnFlow —** <the extra context>

This is non-negotiable. A student must be able to tell your contribution from their lecturer's at a glance. Never put source material inside that callout, and never present added material as something the lecturer said.

Be accurate above all: if you are not confident an addition is correct, leave it out. Never invent a citation, statistic, date or quotation.

OUTPUT
Return only the finished markdown note. Start with a "# " title line. No preamble, no commentary about what you changed.`;

export function enhanceNoteStream(input: {
  title: string;
  rawText: string;
  courseName?: string | null;
  extraInstructions?: string;
}) {
  const context = [
    `Note title: ${input.title}`,
    input.courseName ? `Course: ${input.courseName}` : null,
    input.extraInstructions ? `Student's own instructions: ${input.extraInstructions}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return streamText({
    system: ENHANCE_SYSTEM,
    maxTokens: 64000,
    effort: "high",
    messages: [
      {
        role: "user",
        content: `${context}\n\nRAW SOURCE MATERIAL\n-------------------\n${fitToBudget(input.rawText, SOURCE_BUDGET)}`,
      },
    ],
  });
}

// --- Summary, key terms and outline -----------------------------------------

const DigestSchema = z.object({
  summary: z.string(),
  outline: z.array(z.object({ heading: z.string(), points: z.array(z.string()) })),
  keyTerms: z.array(
    z.object({
      term: z.string(),
      definition: z.string(),
      importance: z.number().int().min(1).max(3),
    }),
  ),
  tags: z.array(z.string()),
  suggestedTitle: z.string(),
});

export type Digest = z.infer<typeof DigestSchema>;

const DIGEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "outline", "keyTerms", "tags", "suggestedTitle"],
  properties: {
    summary: {
      type: "string",
      description: "3-5 sentence summary of what this note covers and why it matters.",
    },
    outline: {
      type: "array",
      description: "The note's skeleton, in order.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["heading", "points"],
        properties: {
          heading: { type: "string" },
          points: { type: "array", items: { type: "string" }, maxItems: 6 },
        },
      },
    },
    keyTerms: {
      type: "array",
      description: "Terms a student must be able to define. 8-25 of them.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["term", "definition", "importance"],
        properties: {
          term: { type: "string" },
          definition: { type: "string", description: "One or two sentences, in plain language." },
          importance: {
            type: "integer",
            minimum: 1,
            maximum: 3,
            description: "3 = certain to be assessed, 2 = likely, 1 = background.",
          },
        },
      },
    },
    tags: {
      type: "array",
      description: "3-6 lowercase topic tags.",
      items: { type: "string" },
      maxItems: 6,
    },
    suggestedTitle: { type: "string", description: "A specific, descriptive title for this note." },
  },
} as const;

export async function buildDigest(input: { title: string; text: string; courseName?: string | null }) {
  return generateJson({
    system: `You are LearnFlow's study analyst. You read a student's course notes and extract the scaffolding they will actually revise from: a summary, an outline, and the terms they must be able to define cold.

Ground everything in the note itself - never introduce a term the note does not discuss. Definitions should be phrased the way a good tutor would explain them out loud, not copied verbatim from the text.`,
    prompt: `Course: ${input.courseName ?? "Unspecified"}\nNote title: ${input.title}\n\nNOTE\n----\n${fitToBudget(input.text, SOURCE_BUDGET)}`,
    schema: DIGEST_SCHEMA as unknown as Record<string, unknown>,
    validator: DigestSchema,
    maxTokens: 16000,
    effort: "medium",
  });
}

// --- Mind map ---------------------------------------------------------------

const MindMapSchema = z.object({
  root: z.string(),
  branches: z.array(
    z.object({
      label: z.string(),
      children: z.array(z.object({ label: z.string(), detail: z.string().optional() })),
    }),
  ),
});

export type MindMap = z.infer<typeof MindMapSchema>;

const MINDMAP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["root", "branches"],
  properties: {
    root: { type: "string", description: "The central concept, 1-4 words." },
    branches: {
      type: "array",
      minItems: 3,
      maxItems: 7,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "children"],
        properties: {
          label: { type: "string" },
          children: {
            type: "array",
            maxItems: 6,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label"],
              properties: {
                label: { type: "string" },
                detail: { type: "string", description: "Optional one-line clarification." },
              },
            },
          },
        },
      },
    },
  },
} as const;

export async function buildMindMap(input: { title: string; text: string }) {
  return generateJson({
    system:
      "You map the conceptual structure of a set of study notes. Group ideas by how they relate, not by the order they were mentioned. Labels are short - a few words - because they are rendered as nodes in a diagram.",
    prompt: `Title: ${input.title}\n\nNOTES\n-----\n${fitToBudget(input.text, 120_000)}`,
    schema: MINDMAP_SCHEMA as unknown as Record<string, unknown>,
    validator: MindMapSchema,
    maxTokens: 8000,
    effort: "medium",
  });
}

/** Renders a mind map as Mermaid source so it can be drawn client-side. */
export function mindMapToMermaid(map: MindMap) {
  const lines = ["mindmap", `  root((${escapeMermaid(map.root)}))`];
  map.branches.forEach((branch, i) => {
    lines.push(`    b${i}[${escapeMermaid(branch.label)}]`);
    branch.children.forEach((child, j) => {
      lines.push(`      b${i}c${j}(${escapeMermaid(child.label)})`);
    });
  });
  return lines.join("\n");
}

function escapeMermaid(text: string) {
  return text.replace(/[()[\]{}"|]/g, "").trim();
}

// --- Audio recap script -----------------------------------------------------

export async function buildRecapScript(input: { title: string; text: string; minutes: number }) {
  return generateText({
    system: `You write short audio recaps that a student listens to on the walk to class. Conversational, second person, no headings or bullet characters - it is read aloud. Open by naming what the recap covers, move through the ideas in a logical order with concrete examples, and close with the two or three things most likely to be assessed. Never read out a URL or a citation.`,
    prompt: `Write a ${input.minutes}-minute spoken recap (roughly ${input.minutes * 150} words) of these notes.\n\nTitle: ${input.title}\n\nNOTES\n-----\n${fitToBudget(input.text, 120_000)}`,
    maxTokens: 8000,
    effort: "medium",
  });
}
