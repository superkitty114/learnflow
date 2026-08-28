import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { PlanBoard } from "./board";

export const metadata = { title: "Study plan" };
export const dynamic = "force-dynamic";

export default async function PlanPage() {
  const user = await requireUser();

  const [plans, courses] = await Promise.all([
    prisma.studyPlan.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        course: { select: { name: true } },
        tasks: {
          orderBy: [{ day: "asc" }, { id: "asc" }],
          include: { note: { select: { id: true, title: true } } },
        },
      },
    }),
    prisma.course.findMany({
      where: { userId: user.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  return (
    <PlanBoard
      plans={plans.map((plan) => ({
        id: plan.id,
        title: plan.title,
        courseName: plan.course?.name ?? null,
        examDate: plan.examDate?.toISOString() ?? null,
        createdAt: plan.createdAt.toISOString(),
        tasks: plan.tasks.map((task) => ({
          id: task.id,
          day: task.day,
          title: task.title,
          description: task.description,
          estMinutes: task.estMinutes,
          kind: task.kind,
          done: task.done,
          noteId: task.noteId,
          noteTitle: task.note?.title ?? null,
        })),
      }))}
      courses={courses}
      enabled={integrations().ai}
    />
  );
}
