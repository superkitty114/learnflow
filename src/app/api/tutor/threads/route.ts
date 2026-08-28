import { prisma } from "@/lib/prisma";
import { route } from "@/lib/api";

export const GET = route(async ({ session }) => {
  const threads = await prisma.chatThread.findMany({
    where: { userId: session.userId },
    orderBy: { updatedAt: "desc" },
    take: 50,
    include: {
      note: { select: { id: true, title: true } },
      course: { select: { id: true, name: true } },
      _count: { select: { messages: true } },
    },
  });
  return { threads };
});
