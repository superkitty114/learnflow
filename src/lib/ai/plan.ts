import { z } from "zod";
import { generateJson } from "./claude";

const TaskSchema = z.object({
  day: z.number().int().min(0),
  title: z.string(),
  description: z.string(),
  estMinutes: z.number().int().min(5).max(240),
  kind: z.enum(["review", "flashcards", "quiz", "watch", "read"]),
  noteTitle: z.string().default(""),
});

const PlanSchema = z.object({
  title: z.string(),
  rationale: z.string(),
  tasks: z.array(TaskSchema).min(1),
});

export type GeneratedPlan = z.infer<typeof PlanSchema>;

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "rationale", "tasks"],
  properties: {
    title: { type: "string" },
    rationale: { type: "string", description: "Two or three sentences on how the plan is sequenced and why." },
    tasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["day", "title", "description", "estMinutes", "kind", "noteTitle"],
        properties: {
          day: { type: "integer", minimum: 0, description: "Days from today. 0 is today." },
          title: { type: "string" },
          description: { type: "string", description: "What to actually do, concretely." },
          estMinutes: { type: "integer", minimum: 5, maximum: 240 },
          kind: { type: "string", enum: ["review", "flashcards", "quiz", "watch", "read"] },
          noteTitle: { type: "string", description: "Exact title of the note this task uses, or empty." },
        },
      },
    },
  },
} as const;

export async function generateStudyPlan(input: {
  courseName: string;
  daysUntilExam: number;
  minutesPerDay: number;
  notes: { title: string; summary: string; mastery: number | null }[];
}) {
  return generateJson({
    system: `You build revision schedules that respect how memory actually works.

- Space each topic across at least three separate days rather than blocking it into one session. Expanding gaps: revisit at roughly day+1, day+3, then day+7.
- Interleave topics within a session instead of massing one topic - it feels harder and works better.
- Lead with retrieval practice (quizzes, flashcards, closed-book recall) over re-reading. Re-reading is the least effective option and should be a small share of the plan.
- Front-load weak topics while there is still time to recover them; give strong topics one light touch late for maintenance.
- Reserve the final two days before the exam for full-coverage practice and consolidation - never introduce new material there.
- Respect the daily minute budget. It is better to schedule less and have it done than to write a plan the student abandons on day three.`,
    prompt: [
      `Course: ${input.courseName}`,
      `Days until the exam: ${input.daysUntilExam}`,
      `Time available per day: ${input.minutesPerDay} minutes`,
      "",
      "MATERIAL (mastery is 0-1 from past quiz performance; null means never tested)",
      ...input.notes.map(
        (n) =>
          `- "${n.title}" — mastery ${n.mastery === null ? "untested" : n.mastery.toFixed(2)} — ${n.summary || "no summary"}`,
      ),
    ].join("\n"),
    schema: PLAN_SCHEMA as unknown as Record<string, unknown>,
    validator: PlanSchema,
    maxTokens: 16000,
    effort: "high",
  });
}
