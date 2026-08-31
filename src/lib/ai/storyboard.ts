import { z } from "zod";
import { generateJson } from "./claude";
import { fitToBudget } from "../text";

/**
 * The explainer pipeline runs in three deliberate stages:
 *
 *   1. plan     - split the notes into teachable topics with a stated objective
 *   2. storyboard - write scene-by-scene narration plus an explicit visual brief
 *   3. render   - hand each scene's brief to Higgsfield (see lib/higgsfield.ts)
 *
 * Stages 1 and 2 are cheap and reviewable; stage 3 costs credits. Keeping them
 * separate means the student approves the plan before any video is generated.
 */

// --- Stage 1: topics ---------------------------------------------------------

const TopicSchema = z.object({
  title: z.string(),
  summary: z.string(),
  learningObjective: z.string(),
  keyPoints: z.array(z.string()),
  suggestedSeconds: z.number().int().min(10).max(180),
});

const TopicPlanSchema = z.object({
  videoTitle: z.string(),
  throughLine: z.string(),
  topics: z.array(TopicSchema).min(1),
});

export type TopicPlan = z.infer<typeof TopicPlanSchema>;

const TOPIC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["videoTitle", "throughLine", "topics"],
  properties: {
    videoTitle: { type: "string" },
    throughLine: {
      type: "string",
      description: "One sentence naming the argument that carries the viewer from the first topic to the last.",
    },
    topics: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "summary", "learningObjective", "keyPoints", "suggestedSeconds"],
        properties: {
          title: { type: "string" },
          summary: { type: "string", description: "Two or three sentences on what this topic covers." },
          learningObjective: {
            type: "string",
            description: "Completes 'After this section the viewer can ...' with an observable ability.",
          },
          keyPoints: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 6 },
          suggestedSeconds: { type: "integer", minimum: 10, maximum: 180 },
        },
      },
    },
  },
} as const;

export async function planTopics(input: {
  title: string;
  text: string;
  targetSeconds: number;
  audience: string;
}) {
  return generateJson({
    system: `You are LearnFlow's explainer producer. You turn a student's notes into the topic plan for a short educational video.

Order topics so each one earns the next: prerequisites first, then the core mechanism, then consequences, applications or edge cases. Merge fragments that are really one idea; split anything that needs two distinct explanations. Skip course logistics entirely.

Every objective must be observable - "can derive the chain rule for a composite function", not "understands derivatives". Budget the running time by teaching load, not by how much text a topic occupied in the notes.`,
    prompt: `Plan a ${Math.round(input.targetSeconds / 60)}-minute explainer for a ${input.audience} audience. Total running time should land near ${input.targetSeconds} seconds across all topics.\n\nSource title: ${input.title}\n\nNOTES\n-----\n${fitToBudget(input.text, 160_000)}`,
    schema: TOPIC_SCHEMA as unknown as Record<string, unknown>,
    validator: TopicPlanSchema,
    maxTokens: 16000,
    effort: "high",
  });
}

// --- Stage 2: storyboard -----------------------------------------------------

const GraphicSchema = z.object({
  element: z.string(),
  purpose: z.string(),
  placement: z.string(),
  timing: z.string(),
});

const SceneSchema = z.object({
  topicIndex: z.number().int().min(0),
  narration: z.string(),
  onScreenText: z.string().default(""),
  visualDirection: z.string(),
  graphics: z.array(GraphicSchema).default([]),
  cameraMotion: z.string().default("slow push in"),
  transition: z.string().default("cut"),
  durationSec: z.number().int().min(3).max(20),
  imagePrompt: z.string(),
  motionPrompt: z.string(),
  negativePrompt: z.string().default(""),
});

const StoryboardSchema = z.object({
  scenes: z.array(SceneSchema).min(1),
});

export type Storyboard = z.infer<typeof StoryboardSchema>;
export type StoryboardScene = z.infer<typeof SceneSchema>;

const STORYBOARD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["scenes"],
  properties: {
    scenes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "topicIndex",
          "narration",
          "onScreenText",
          "visualDirection",
          "graphics",
          "cameraMotion",
          "transition",
          "durationSec",
          "imagePrompt",
          "motionPrompt",
          "negativePrompt",
        ],
        properties: {
          topicIndex: { type: "integer", minimum: 0, description: "0-based index of the topic this scene belongs to." },
          narration: {
            type: "string",
            description: "Exactly what the voiceover says. Spoken register. Roughly 2.5 words per second of duration.",
          },
          onScreenText: {
            type: "string",
            description: "The literal words rendered on screen - a term, a formula, a short label. Keep it under 10 words. May be empty.",
          },
          visualDirection: {
            type: "string",
            description: "What the shot shows and how it evolves, in plain production language.",
          },
          graphics: {
            type: "array",
            description: "Every distinct graphic element the renderer must include, one entry each.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["element", "purpose", "placement", "timing"],
              properties: {
                element: {
                  type: "string",
                  description: "The specific thing to draw: 'labelled axes with a rising exponential curve', 'three stacked membrane layers', 'a two-column comparison table'.",
                },
                purpose: { type: "string", description: "The point in the narration this graphic makes land." },
                placement: { type: "string", description: "Where in frame: 'centre', 'lower third', 'right half beside the diagram'." },
                timing: { type: "string", description: "When it appears: 'from the first word', 'as the narrator says \"threshold\"'." },
              },
            },
          },
          cameraMotion: { type: "string", description: "e.g. 'slow push in', 'gentle pan left', 'locked off', 'orbit right'." },
          transition: { type: "string", enum: ["cut", "dissolve", "wipe", "match cut"] },
          durationSec: { type: "integer", minimum: 3, maximum: 20 },
          imagePrompt: {
            type: "string",
            description: "Self-contained prompt for the keyframe image model. Describe the composition, every graphic element and label, the colour palette, lighting and style. Assume the model has no other context.",
          },
          motionPrompt: {
            type: "string",
            description: "Prompt for the image-to-video model describing only how the keyframe should move over the shot's duration.",
          },
          negativePrompt: { type: "string", description: "What must not appear, e.g. 'garbled text, watermark, human faces, extra limbs'." },
        },
      },
    },
  },
} as const;

const STORYBOARD_SYSTEM = `You are LearnFlow's storyboard director. You turn a topic plan into a shot-by-shot brief for an AI video generator, and you write it so precisely that the generator has nothing left to guess.

STRUCTURE
- Open with one scene that poses the question the video answers. Close with one scene that consolidates. In between, 2-4 scenes per topic, each carrying exactly one beat of the explanation.
- narration is the actual voiceover script. Write for the ear: short sentences, second person, no bullet syntax, no "in this video we will". Match its length to durationSec at roughly 2.5 words per second.
- Scenes run 5-12 seconds. Anything longer is two scenes.

THE VISUAL BRIEF
Every scene must earn its picture. Choose the form that carries the idea:
- a process or sequence -> a flow of labelled stages with arrows
- a comparison -> a side-by-side or two-column table
- a quantity changing -> labelled axes with the curve drawn on
- a structure or anatomy -> a cross-section with callout labels
- an abstraction -> one concrete metaphor, held consistently across the whole video

List each graphic element separately in graphics, with what it is, why it is there, where it sits in frame and when it appears. "A diagram of the process" is a failure; "four rounded rectangles left to right labelled Stimulus, Receptor, Integration, Response, joined by arrows, with the third highlighted in amber" is the standard.

WRITING PROMPTS FOR THE RENDERER
imagePrompt is read by an image model with no memory of anything else - it must stand completely alone. State the composition, every element and its label, the palette, the lighting, the aspect framing and the art style, in that order. Name the visual style consistently in every scene so the video looks like one piece.

Text rendering is where AI video most often fails, so: never put more than a few words on screen, always repeat the exact on-screen words inside imagePrompt in quotation marks, and always list "garbled text, misspelled labels, watermark" in negativePrompt.

motionPrompt describes only movement applied to that still: a slow push toward the highlighted stage, a gentle parallax, a curve drawing itself in. Keep motion calm and educational - never whip pans, never fast cuts, never anything that competes with the narration.`;

export async function buildStoryboard(input: {
  videoTitle: string;
  throughLine: string;
  topics: { title: string; summary: string; learningObjective: string; keyPoints: string[]; suggestedSeconds: number }[];
  style: string;
  aspectRatio: string;
  audience: string;
  notesExcerpt: string;
}) {
  return generateJson({
    system: STORYBOARD_SYSTEM,
    prompt: [
      `Video: ${input.videoTitle}`,
      `Through-line: ${input.throughLine}`,
      `Audience: ${input.audience}`,
      `Visual style (name this style verbatim in every imagePrompt): ${input.style}`,
      `Aspect ratio: ${input.aspectRatio}`,
      "",
      "TOPICS",
      "------",
      ...input.topics.map((topic, i) =>
        [
          `[topicIndex ${i}] ${topic.title} (~${topic.suggestedSeconds}s)`,
          `  Objective: ${topic.learningObjective}`,
          `  Summary: ${topic.summary}`,
          `  Key points: ${topic.keyPoints.join(" | ")}`,
        ].join("\n"),
      ),
      "",
      "SOURCE NOTES (for factual accuracy - every label and number you put on screen must come from here)",
      "-----------------------------------------------------------------------------------------------",
      fitToBudget(input.notesExcerpt, 100_000),
    ].join("\n"),
    schema: STORYBOARD_SCHEMA as unknown as Record<string, unknown>,
    validator: StoryboardSchema,
    maxTokens: 64000,
    effort: "high",
  });
}

/**
 * Assembles the final instruction string handed to the image model. The
 * storyboard already wrote a standalone imagePrompt; this appends the
 * production constraints that are identical for every scene, so the model gets
 * one unambiguous brief rather than two competing ones.
 */
export function composeImageBrief(scene: {
  imagePrompt: string;
  onScreenText: string;
  graphics: { element: string; placement: string }[];
  style: string;
  aspectRatio: string;
}) {
  const parts = [scene.imagePrompt.trim()];

  if (scene.graphics.length) {
    parts.push(
      `Required elements: ${scene.graphics
        .map((g) => `${g.element} (${g.placement})`)
        .join("; ")}.`,
    );
  }
  if (scene.onScreenText.trim()) {
    parts.push(`Render this text exactly, spelled correctly and clearly legible: "${scene.onScreenText.trim()}".`);
  }
  parts.push(
    `Style: ${scene.style}. Educational explainer frame, ${scene.aspectRatio} composition, clean uncluttered layout, high contrast between the subject and the background, generous margins so nothing is cropped.`,
  );
  return parts.join(" ");
}

export function composeMotionBrief(scene: { motionPrompt: string; cameraMotion: string }) {
  return `${scene.motionPrompt.trim()} Camera: ${scene.cameraMotion}. Smooth, slow, continuous motion suitable for an educational explainer; keep all text and labels stable, legible and unwarped throughout the shot.`;
}
