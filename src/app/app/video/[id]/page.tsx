import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { VideoStudio } from "./studio";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await prisma.videoProject.findUnique({ where: { id }, select: { title: true } });
  return { title: project?.title ?? "Explainer" };
}

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  const project = await prisma.videoProject.findFirst({
    where: { id, userId: user.id },
    include: {
      note: { select: { id: true, title: true } },
      topics: { orderBy: { index: "asc" } },
      scenes: { orderBy: { index: "asc" } },
    },
  });

  if (!project) notFound();

  return (
    <VideoStudio
      project={{
        id: project.id,
        title: project.title,
        status: project.status,
        progress: project.progress,
        style: project.style,
        aspectRatio: project.aspectRatio,
        targetSeconds: project.targetSeconds,
        audience: project.audience,
        throughLine: project.narrationScript ?? "",
        error: project.error,
        noteId: project.noteId,
        noteTitle: project.note.title,
      }}
      topics={project.topics.map((topic) => ({
        id: topic.id,
        index: topic.index,
        title: topic.title,
        summary: topic.summary,
        learningObjective: topic.learningObjective,
        keyPoints: safeParse<string[]>(topic.keyPoints, []),
      }))}
      scenes={project.scenes.map((scene) => ({
        id: scene.id,
        index: scene.index,
        topicId: scene.topicId,
        narration: scene.narration,
        onScreenText: scene.onScreenText,
        visualDirection: scene.visualDirection,
        graphics: safeParse<{ element: string; purpose: string; placement: string; timing: string }[]>(
          scene.graphics,
          [],
        ),
        cameraMotion: scene.cameraMotion,
        transition: scene.transition,
        durationSec: scene.durationSec,
        imagePrompt: scene.imagePrompt,
        motionPrompt: scene.motionPrompt,
        negativePrompt: scene.negativePrompt,
        status: scene.status,
        keyframeUrl: scene.keyframeUrl,
        videoUrl: scene.videoUrl,
        error: scene.error,
      }))}
      videoEnabled={integrations().video}
    />
  );
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
