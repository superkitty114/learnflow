import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { transcriptionProvider } from "@/lib/env";
import { Recorder } from "./recorder";

export const metadata = { title: "Record a lecture" };
export const dynamic = "force-dynamic";

export default async function RecordPage() {
  const user = await requireUser();
  const courses = await prisma.course.findMany({
    where: { userId: user.id },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <p className="eyebrow">Capture</p>
        <h1 className="mt-1.5 text-[2rem]">Record a lecture</h1>
        <p className="mt-2 max-w-xl text-[15px] text-soft">
          Leave this tab open through the class. When you stop, the recording is transcribed and
          becomes a note you can clean up, quiz yourself on and turn into flashcards.
        </p>
      </header>

      <Recorder courses={courses} provider={transcriptionProvider()} />
    </div>
  );
}
