import { prisma } from "@/lib/prisma";
import { route, ownedVideo, HttpError } from "@/lib/api";
import { buildStoryboard } from "@/lib/ai/storyboard";
import { studyText } from "@/lib/notes";

export const maxDuration = 300;

/**
 * Stage 2: turn the approved topic plan into a shot-by-shot storyboard,
 * including the exact brief - narration, on-screen text, every graphic element,
 * camera motion and the literal prompts - that Higgsfield will be given.
 * Still no credits spent; the student can edit any scene before rendering.
 */
export const POST = route(async ({ session, params }) => {
  const project = await ownedVideo(session.userId, params.id);

  const [topics, note] = await Promise.all([
    prisma.videoTopic.findMany({ where: { projectId: project.id }, orderBy: { index: "asc" } }),
    prisma.note.findUnique({ where: { id: project.noteId } }),
  ]);

  if (!topics.length) throw new HttpError(400, "Plan the topics first.");
  if (!note) throw new HttpError(404, "The source note no longer exists.");

  const storyboard = await buildStoryboard({
    videoTitle: project.title,
    throughLine: project.narrationScript ?? "",
    topics: topics.map((topic) => ({
      title: topic.title,
      summary: topic.summary,
      learningObjective: topic.learningObjective,
      keyPoints: safeParse<string[]>(topic.keyPoints, []),
      suggestedSeconds: Math.round(project.targetSeconds / topics.length),
    })),
    style: project.style,
    aspectRatio: project.aspectRatio,
    audience: project.audience,
    notesExcerpt: studyText(note),
  });

  await prisma.scene.deleteMany({ where: { projectId: project.id } });

  await prisma.scene.createMany({
    data: storyboard.scenes.map((scene, index) => ({
      projectId: project.id,
      topicId: topics[Math.min(scene.topicIndex, topics.length - 1)]?.id ?? null,
      index,
      narration: scene.narration,
      onScreenText: scene.onScreenText,
      visualDirection: scene.visualDirection,
      graphics: JSON.stringify(scene.graphics),
      cameraMotion: scene.cameraMotion,
      transition: scene.transition,
      durationSec: scene.durationSec,
      imagePrompt: scene.imagePrompt,
      motionPrompt: scene.motionPrompt,
      negativePrompt: scene.negativePrompt,
      status: "PENDING",
    })),
  });

  const updated = await prisma.videoProject.update({
    where: { id: project.id },
    data: {
      status: "STORYBOARDED",
      progress: 0,
      error: null,
      narrationScript: storyboard.scenes.map((scene) => scene.narration).join("\n\n"),
    },
    include: { scenes: { orderBy: { index: "asc" } }, topics: { orderBy: { index: "asc" } } },
  });

  return { project: updated };
});

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
