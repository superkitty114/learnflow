import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody } from "@/lib/api";

const Create = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().max(40).optional(),
  term: z.string().trim().max(40).optional(),
  color: z.enum(["violet", "sky", "emerald", "amber", "rose", "cyan"]).default("violet"),
});

export const GET = route(async ({ session }) => {
  const courses = await prisma.course.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { notes: true, quizzes: true, decks: true } } },
  });
  return { courses };
});

export const POST = route(async ({ session, req }) => {
  const data = await parseBody(req, Create);
  const course = await prisma.course.create({ data: { ...data, userId: session.userId } });
  return { course };
});
