import { prisma } from "@/lib/prisma";
import { route, ownedVideo } from "@/lib/api";

export const GET = route(async ({ session, params }) => {
  await ownedVideo(session.userId, params.id);
  const project = await prisma.videoProject.findUnique({
    where: { id: params.id },
    include: {
      note: { select: { id: true, title: true } },
      topics: { orderBy: { index: "asc" } },
      scenes: { orderBy: { index: "asc" } },
    },
  });
  return { project };
});

export const DELETE = route(async ({ session, params }) => {
  await ownedVideo(session.userId, params.id);
  await prisma.videoProject.delete({ where: { id: params.id } });
  return { ok: true };
});
