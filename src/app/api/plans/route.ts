import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";
import { generateStudyPlan } from "@/lib/ai/plan";

export const maxDuration = 300;

const Create = z.object({
  courseId: z.string().cuid().nullable().default(null),
  examDate: z.string().datetime().nullable().default(null),
  minutesPerDay: z.number().int().min(15).max(480).default(60),
});

export const GET = route(async ({ session }) => {
  const plans = await prisma.studyPlan.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: "desc" },
    include: {
      course: { select: { id: true, name: true, color: true } },
      tasks: { orderBy: [{ day: "asc" }, { id: "asc" }] },
    },
  });
  return { plans };
});

export const POST = route(async ({ session, req }) => {
  const body = await parseBody(req, Create);

  const notes = await prisma.note.findMany({
    where: { userId: session.userId, archived: false, ...(body.courseId ? { courseId: body.courseId } : {}) },
    select: { id: true, title: true, summary: true },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });
  if (!notes.length) throw new HttpError(400, "Add some notes before generating a plan.");

  const mastery = await prisma.topicMastery.groupBy({
    by: ["noteId"],
    where: { userId: session.userId },
    _avg: { mastery: true },
  });
  const masteryByNote = new Map(mastery.map((m) => [m.noteId, m._avg.mastery]));

  const course = body.courseId
    ? await prisma.course.findFirst({ where: { id: body.courseId, userId: session.userId } })
    : null;

  const examDate = body.examDate ? new Date(body.examDate) : null;
  const daysUntilExam = examDate
    ? Math.max(1, Math.ceil((examDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
    : 14;

  const generated = await generateStudyPlan({
    courseName: course?.name ?? "All courses",
    daysUntilExam,
    minutesPerDay: body.minutesPerDay,
    notes: notes.map((note) => ({
      title: note.title,
      summary: note.summary ?? "",
      mastery: masteryByNote.get(note.id) ?? null,
    })),
  });

  const noteByTitle = new Map(notes.map((note) => [note.title.toLowerCase(), note.id]));

  const plan = await prisma.studyPlan.create({
    data: {
      userId: session.userId,
      courseId: body.courseId,
      title: generated.title,
      examDate,
      tasks: {
        create: generated.tasks
          .filter((task) => task.day < daysUntilExam + 1)
          .map((task) => ({
            userId: session.userId,
            day: task.day,
            title: task.title,
            description: task.description,
            estMinutes: task.estMinutes,
            kind: task.kind,
            noteId: noteByTitle.get(task.noteTitle.toLowerCase()) ?? null,
          })),
      },
    },
    include: { tasks: { orderBy: [{ day: "asc" }, { id: "asc" }] } },
  });

  return { plan, rationale: generated.rationale };
});
