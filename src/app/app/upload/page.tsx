import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { Uploader } from "./uploader";

export const metadata = { title: "Upload" };
export const dynamic = "force-dynamic";

export default async function UploadPage() {
  const user = await requireUser();
  const [courses, notes] = await Promise.all([
    prisma.course.findMany({
      where: { userId: user.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.note.findMany({
      where: { userId: user.id, archived: false },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, title: true },
    }),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="eyebrow">Capture</p>
        <h1 className="mt-1.5 text-[2rem]">Upload your material</h1>
        <p className="mt-2 max-w-xl text-[15px] text-soft">
          Slide decks, readings, past papers, a recording from your phone. Add them to an existing
          note to keep everything for one lecture together, or start a new one.
        </p>
      </header>

      <Uploader courses={courses} notes={notes} />
    </div>
  );
}
