import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";
import { recordActivity } from "@/lib/gamify";

const Body = z.object({ done: z.boolean() });

export const PATCH = route(async ({ session, req, params }) => {
  const { done } = await parseBody(req, Body);
  const task = await prisma.studyTask.findFirst({
    where: { id: params.id, userId: session.userId },
  });
  if (!task) throw new HttpError(404, "Task not found");

  const updated = await prisma.studyTask.update({ where: { id: task.id }, data: { done } });
  if (done && !task.done) {
    await recordActivity(session.userId, "task_completed", { minutes: task.estMinutes });
  }
  return { task: updated };
});
