import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { CourseManager } from "./course-manager";

export const metadata = { title: "Courses" };
export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const user = await requireUser();
  const courses = await prisma.course.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { notes: true, quizzes: true, decks: true } } },
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="eyebrow">Organise</p>
        <h1 className="mt-1.5 text-[2rem]">Courses</h1>
        <p className="mt-2 max-w-xl text-[15px] text-soft">
          Group your notes by class. Courses give the tutor and your study plans the context to work
          across a whole module rather than one lecture.
        </p>
      </header>

      <CourseManager initial={courses} />
    </div>
  );
}
