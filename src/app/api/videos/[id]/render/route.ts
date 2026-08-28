import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedVideo, HttpError } from "@/lib/api";
import { composeImageBrief, composeMotionBrief } from "@/lib/ai/storyboard";
import { generateKeyframe, generateSceneVideo, videoEnabled } from "@/lib/higgsfield";
import { recordActivity } from "@/lib/gamify";

export const maxDuration = 300;

const Body = z.object({
  /** Render one specific scene (a retry), or leave unset to take the next pending one. */
  sceneId: z.string().cuid().nullable().default(null),
});

/**
 * Stage 3: render a single scene through Higgsfield, then return progress.
 *
 * One scene per request, driven by the client, is deliberate. A ten-scene video
 * is twenty generation jobs and the better part of an hour - far past any HTTP
 * timeout. Rendering one at a time gives live progress, survives a closed tab
 * (the next request picks up where it left off), and lets a single failed scene
 * be retried without re-spending credits on the nine that worked.
 */
export const POST = route(async ({ session, req, params }) => {
  const project = await ownedVideo(session.userId, params.id);
  if (!videoEnabled()) {
    throw new HttpError(
      503,
      "Higgsfield isn't connected. Add HIGGSFIELD_CREDENTIALS to render video explainers - the storyboard above is ready to go when you do.",
    );
  }

  const { sceneId } = await parseBody(req, Body);

  const scene = sceneId
    ? await prisma.scene.findFirst({ where: { id: sceneId, projectId: project.id } })
    : await prisma.scene.findFirst({
        where: { projectId: project.id, status: { in: ["PENDING", "ERROR"] } },
        orderBy: { index: "asc" },
      });

  if (!scene) {
    const done = await finish(project.id);
    return { done: true, project: done, scene: null };
  }

  await prisma.videoProject.update({
    where: { id: project.id },
    data: { status: "RENDERING", error: null },
  });
  await prisma.scene.update({ where: { id: scene.id }, data: { status: "RENDERING", error: null } });

  try {
    // 1. The keyframe carries every graphic and label the storyboard specified.
    let keyframeUrl = scene.keyframeUrl;
    if (!keyframeUrl) {
      const imageBrief = composeImageBrief({
        imagePrompt: scene.imagePrompt,
        onScreenText: scene.onScreenText,
        graphics: safeParse<{ element: string; placement: string }[]>(scene.graphics, []),
        style: project.style,
        aspectRatio: project.aspectRatio,
      });

      const image = await generateKeyframe({
        prompt: imageBrief,
        negativePrompt: scene.negativePrompt || "garbled text, misspelled labels, watermark",
        aspectRatio: project.aspectRatio,
      });

      if (image.status !== "completed" || !image.url) {
        throw new Error(image.error ?? "Higgsfield did not return a keyframe");
      }
      keyframeUrl = image.url;
      await prisma.scene.update({
        where: { id: scene.id },
        data: { keyframeUrl, providerRequestId: image.id },
      });
    }

    // 2. Animate that exact frame, so the labels stay where they were drawn.
    const video = await generateSceneVideo({
      prompt: composeMotionBrief({ motionPrompt: scene.motionPrompt, cameraMotion: scene.cameraMotion }),
      imageUrl: keyframeUrl,
      negativePrompt: scene.negativePrompt || undefined,
      durationSec: scene.durationSec,
    });

    if (video.status !== "completed" || !video.url) {
      throw new Error(video.error ?? "Higgsfield did not return a video");
    }

    const updatedScene = await prisma.scene.update({
      where: { id: scene.id },
      data: { status: "READY", videoUrl: video.url, providerRequestId: video.id, error: null },
    });

    const progress = await recomputeProgress(project.id);
    const remaining = await prisma.scene.count({
      where: { projectId: project.id, status: { in: ["PENDING", "ERROR"] } },
    });

    if (remaining === 0) {
      const done = await finish(project.id);
      await recordActivity(session.userId, "video_rendered", { meta: { projectId: project.id } });
      return { done: true, scene: updatedScene, progress: 100, remaining: 0, project: done };
    }

    return { done: false, scene: updatedScene, progress, remaining };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Render failed";
    await prisma.scene.update({
      where: { id: scene.id },
      data: { status: "ERROR", error: message.slice(0, 500) },
    });
    await prisma.videoProject.update({
      where: { id: project.id },
      data: { status: "ERROR", error: message.slice(0, 500) },
    });
    throw new HttpError(502, `Scene ${scene.index + 1} failed: ${message}`);
  }
});

async function recomputeProgress(projectId: string) {
  const [total, ready] = await Promise.all([
    prisma.scene.count({ where: { projectId } }),
    prisma.scene.count({ where: { projectId, status: "READY" } }),
  ]);
  const progress = total ? Math.round((ready / total) * 100) : 0;
  await prisma.videoProject.update({ where: { id: projectId }, data: { progress } });
  return progress;
}

async function finish(projectId: string) {
  const failed = await prisma.scene.count({ where: { projectId, status: "ERROR" } });
  return prisma.videoProject.update({
    where: { id: projectId },
    data: { status: failed ? "ERROR" : "READY", progress: await recomputeProgress(projectId) },
    include: { scenes: { orderBy: { index: "asc" } } },
  });
}

function safeParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json) as T;
  } catch {
    return fallback;
  }
}
