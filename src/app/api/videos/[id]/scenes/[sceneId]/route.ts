import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, ownedVideo, HttpError } from "@/lib/api";

const Update = z.object({
  narration: z.string().max(4000).optional(),
  onScreenText: z.string().max(300).optional(),
  visualDirection: z.string().max(4000).optional(),
  imagePrompt: z.string().max(6000).optional(),
  motionPrompt: z.string().max(4000).optional(),
  negativePrompt: z.string().max(2000).optional(),
  cameraMotion: z.string().max(200).optional(),
  durationSec: z.number().int().min(3).max(20).optional(),
  graphics: z
    .array(
      z.object({
        element: z.string().max(600),
        purpose: z.string().max(600).default(""),
        placement: z.string().max(200).default(""),
        timing: z.string().max(200).default(""),
      }),
    )
    .optional(),
});

/** Lets the student rewrite any part of the brief before rendering. */
export const PATCH = route(async ({ session, req, params }) => {
  await ownedVideo(session.userId, params.id);
  const scene = await prisma.scene.findFirst({
    where: { id: params.sceneId, projectId: params.id },
  });
  if (!scene) throw new HttpError(404, "Scene not found");

  const body = await parseBody(req, Update);
  const { graphics, ...rest } = body;

  const updated = await prisma.scene.update({
    where: { id: scene.id },
    data: { ...rest, ...(graphics ? { graphics: JSON.stringify(graphics) } : {}) },
  });
  return { scene: updated };
});
