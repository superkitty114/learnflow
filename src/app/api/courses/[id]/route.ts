import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";

const Update = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  code: z.string().trim().max(40).nullable().optional(),
  term: z.string().trim().max(40).nullable().optional(),
  color: z.enum(["violet", "sky", "emerald", "amber", "rose", "cyan"]).optional(),
});

async function owned(userId: string, id: string) {
  const course = await prisma.course.findFirst({ where: { id, userId } });
  if (!course) throw new HttpError(404, "Course not found");
  return course;
}

export const PATCH = route(async ({ session, req, params }) => {
  await owned(session.userId, params.id);
  const data = await parseBody(req, Update);
  const course = await prisma.course.update({ where: { id: params.id }, data });
  return { course };
});

export const DELETE = route(async ({ session, params }) => {
  await owned(session.userId, params.id);
  await prisma.course.delete({ where: { id: params.id } });
  return { ok: true };
});
