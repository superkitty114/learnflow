import { z } from "zod";
import { generateJson } from "./claude";
import { fitToBudget } from "../text";

export const QUESTION_TYPES = ["MCQ", "MULTI", "TF", "SHORT", "LONG", "CLOZE"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

const GeneratedQuestion = z.object({
  type: z.enum(QUESTION_TYPES),
  prompt: z.string(),
  options: z.array(z.string()).default([]),
  correctIndices: z.array(z.number().int()).default([]),
  modelAnswer: z.string().default(""),
  rubric: z.string().default(""),
  explanation: z.string(),
  topic: z.string(),
  bloom: z.enum(["remember", "understand", "apply", "analyze", "evaluate", "create"]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  points: z.number().int().min(1).max(10),
  sourceQuote: z.string().default(""),
});

const QuizSchema = z.object({
  title: z.string(),
  instructions: z.string(),
  questions: z.array(GeneratedQuestion).min(1),
});

export type GeneratedQuiz = z.infer<typeof QuizSchema>;

const QUIZ_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "instructions", "questions"],
  properties: {
    title: { type: "string" },
    instructions: { type: "string", description: "One or two sentences shown before the student starts." },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "type",
          "prompt",
          "options",
          "correctIndices",
          "modelAnswer",
          "rubric",
          "explanation",
          "topic",
          "bloom",
          "difficulty",
          "points",
          "sourceQuote",
        ],
        properties: {
          type: { type: "string", enum: [...QUESTION_TYPES] },
          prompt: { type: "string" },
          options: {
            type: "array",
            items: { type: "string" },
            description:
              "MCQ: exactly 4. MULTI: 5 or 6. TF: exactly ['True','False']. Empty for SHORT, LONG and CLOZE.",
          },
          correctIndices: {
            type: "array",
            items: { type: "integer" },
            description:
              "0-based indices into options. Exactly one for MCQ and TF, two or three for MULTI, empty otherwise.",
          },
          modelAnswer: {
            type: "string",
            description:
              "For SHORT, LONG and CLOZE: the answer a full-credit response contains. Empty for choice questions.",
          },
          rubric: {
            type: "string",
            description:
              "For SHORT and LONG: the specific points a grader awards credit for. Empty otherwise.",
          },
          explanation: {
            type: "string",
            description:
              "Why the answer is right AND why each tempting wrong option is wrong. This is the teaching moment.",
          },
          topic: { type: "string", description: "The sub-topic, matched to the note's own vocabulary." },
          bloom: {
            type: "string",
            enum: ["remember", "understand", "apply", "analyze", "evaluate", "create"],
          },
          difficulty: { type: "string", enum: ["easy", "medium", "hard"] },
          points: { type: "integer", minimum: 1, maximum: 10 },
          sourceQuote: {
            type: "string",
            description: "The passage from the notes this question is grounded in. Quote it verbatim.",
          },
        },
      },
    },
  },
} as const;

const QUIZ_SYSTEM = `You are LearnFlow's assessment writer. You write exams that reveal whether a student actually understands the material - not whether they can pattern-match the phrasing of their notes.

WHAT MAKES A QUESTION GOOD
- It tests one idea, and a student who understands that idea gets it right while one who memorised the words does not.
- Distractors are wrong for an interesting reason: the classic misconception, the right idea applied to the wrong case, an off-by-one or unit error, a plausible-sounding inversion. Never filler, never obviously absurd.
- Options are parallel in length, grammar and specificity. The correct answer is not systematically the longest or most hedged one.
- The stem stands alone: no "according to the notes", no "which of the following is true" without a subject.
- Application beats recall. Push past definitions into worked scenarios, edge cases, comparisons and "what happens if we change X" whenever the material allows it.

HARD RULES
- Every question is answerable purely from the supplied material. Set sourceQuote to the passage that justifies the answer - if you cannot quote one, do not ask the question.
- Never write "all of the above", "none of the above", or "both A and B".
- Spread correct answers evenly across the option positions.
- Vary the topics. Do not ask three questions about the same paragraph while ignoring half the material.
- The explanation teaches: state why the key is right, then address each distractor's specific error.`;

export type QuizRequest = {
  title: string;
  text: string;
  courseName?: string | null;
  count: number;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  types: QuestionType[];
  mode: "PRACTICE" | "EXAM" | "ADAPTIVE" | "WEAK_AREAS";
  /** Topics the student is currently weakest at, for targeted retakes. */
  focusTopics?: string[];
  /** Prompts already asked, so a retake produces genuinely new questions. */
  avoidPrompts?: string[];
};

export async function generateQuiz(request: QuizRequest) {
  const modeBrief: Record<QuizRequest["mode"], string> = {
    PRACTICE:
      "A practice set. Mix difficulty so the student builds confidence early and is stretched by the end.",
    EXAM:
      "A summative exam. Cover the full breadth of the material, weight the marks realistically, and include at least one extended-response question that requires synthesis across topics.",
    ADAPTIVE:
      "A diagnostic set. Spread questions across every distinct topic so weak areas are exposed quickly.",
    WEAK_AREAS:
      "A targeted retake. Concentrate on the listed weak topics and approach each from a different angle than a straightforward definition.",
  };

  return generateJson({
    system: QUIZ_SYSTEM,
    prompt: [
      `Write exactly ${request.count} questions.`,
      `Mode: ${modeBrief[request.mode]}`,
      `Difficulty: ${request.difficulty === "mixed" ? "a deliberate mix of easy, medium and hard" : request.difficulty}`,
      `Allowed question types: ${request.types.join(", ")}. Distribute them sensibly across the set.`,
      request.focusTopics?.length
        ? `Concentrate on these weak topics: ${request.focusTopics.join("; ")}.`
        : null,
      request.avoidPrompts?.length
        ? `The student has already seen these questions - ask about the same material differently:\n${request.avoidPrompts
            .slice(0, 40)
            .map((p) => `- ${p}`)
            .join("\n")}`
        : null,
      "",
      `Course: ${request.courseName ?? "Unspecified"}`,
      `Material title: ${request.title}`,
      "",
      "STUDY MATERIAL",
      "--------------",
      fitToBudget(request.text, 200_000),
    ]
      .filter(Boolean)
      .join("\n"),
    schema: QUIZ_SCHEMA as unknown as Record<string, unknown>,
    validator: QuizSchema,
    maxTokens: 64000,
    effort: "high",
  });
}

// --- Grading of written answers ---------------------------------------------

const GradedAnswer = z.object({
  questionIndex: z.number().int(),
  awarded: z.number(),
  feedback: z.string(),
  missedPoints: z.array(z.string()).default([]),
});

const GradingSchema = z.object({
  grades: z.array(GradedAnswer),
  overall: z.string(),
});

export type Grading = z.infer<typeof GradingSchema>;

const GRADING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["grades", "overall"],
  properties: {
    grades: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["questionIndex", "awarded", "feedback", "missedPoints"],
        properties: {
          questionIndex: { type: "integer" },
          awarded: { type: "number", description: "Marks awarded, from 0 to the question's maximum." },
          feedback: {
            type: "string",
            description: "Two or three sentences addressed to the student, naming what earned credit and what did not.",
          },
          missedPoints: {
            type: "array",
            items: { type: "string" },
            description: "Rubric points the answer did not cover.",
          },
        },
      },
    },
    overall: {
      type: "string",
      description:
        "A short paragraph on the pattern across answers and the single most useful thing to study next.",
    },
  },
} as const;

export type GradeRequest = {
  items: {
    index: number;
    prompt: string;
    modelAnswer: string;
    rubric: string;
    maxPoints: number;
    studentAnswer: string;
  }[];
};

export async function gradeWrittenAnswers(request: GradeRequest) {
  return generateJson({
    system: `You grade a student's written exam answers.

Grade the understanding, not the wording: an answer that reaches the right conclusion by a different valid route earns full marks, and correct content phrased informally is still correct. Award partial credit generously where genuine understanding is visible, and withhold it where the answer is vague, circular, or contradicts the material. Spelling and grammar never cost marks unless a term is wrong in a way that changes the meaning.

Address the student directly as "you". Be specific and warm but never inflate: telling someone a shaky answer was fine is what fails them on the real exam. Blank or off-topic answers get zero and a one-line pointer to what was being asked.`,
    prompt: `Grade each answer. Award between 0 and the stated maximum.\n\n${request.items
      .map(
        (item) =>
          [
            `--- Question ${item.index} (max ${item.maxPoints} marks) ---`,
            `Question: ${item.prompt}`,
            `Model answer: ${item.modelAnswer || "(none supplied)"}`,
            `Rubric: ${item.rubric || "(none supplied - judge against the model answer)"}`,
            `Student's answer: ${item.studentAnswer || "(left blank)"}`,
          ].join("\n"),
      )
      .join("\n\n")}`,
    schema: GRADING_SCHEMA as unknown as Record<string, unknown>,
    validator: GradingSchema,
    maxTokens: 16000,
    effort: "medium",
  });
}
