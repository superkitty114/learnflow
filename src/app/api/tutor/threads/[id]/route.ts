import { prisma } from "@/lib/prisma";
import { route, HttpError } from "@/lib/api";

export const GET = route(async ({ session, params }) => {
  const thread = await prisma.chatThread.findFirst({
    where: { id: params.id, userId: session.userId },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      note: { select: { id: true, title: true } },
      course: { select: { id: true, name: true } },
    },
  });
  if (!thread) throw new HttpError(404, "Conversation not found");
  return { thread };
});

export const DELETE = route(async ({ session, params }) => {
  const thread = await prisma.chatThread.findFirst({
    where: { id: params.id, userId: session.userId },
  });
  if (!thread) throw new HttpError(404, "Conversation not found");
  await prisma.chatThread.delete({ where: { id: thread.id } });
  return { ok: true };
});
