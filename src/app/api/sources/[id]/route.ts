import { prisma } from "@/lib/prisma";
import { route, HttpError } from "@/lib/api";
import { deleteObject } from "@/lib/storage";

export const GET = route(async ({ session, params }) => {
  const source = await prisma.source.findFirst({
    where: { id: params.id, userId: session.userId },
    include: { segments: { orderBy: { index: "asc" } } },
  });
  if (!source) throw new HttpError(404, "Source not found");
  return { source };
});

export const DELETE = route(async ({ session, params }) => {
  const source = await prisma.source.findFirst({ where: { id: params.id, userId: session.userId } });
  if (!source) throw new HttpError(404, "Source not found");
  if (source.storageKey) await deleteObject(source.storageKey).catch(() => {});
  await prisma.source.delete({ where: { id: source.id } });
  return { ok: true };
});
