import Link from "next/link";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { Empty } from "@/components/ui";

export const metadata = { title: "Notes" };
export const dynamic = "force-dynamic";

const COURSE_COLORS: Record<string, string> = {
  violet: "#7c5cff",
  sky: "#3b9ae1",
  emerald: "#2f9e70",
  amber: "#c8942c",
  rose: "#c9476c",
  cyan: "#1f9ba8",
};

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string; archived?: string }>;
}) {
  const user = await requireUser();
  const { course, archived } = await searchParams;
  const showArchived = archived === "true";

  const [notes, courses] = await Promise.all([
    prisma.note.findMany({
      where: { userId: user.id, archived: showArchived, ...(course ? { courseId: course } : {}) },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        summary: true,
        status: true,
        sourceType: true,
        wordCount: true,
        updatedAt: true,
        course: { select: { id: true, name: true, color: true } },
        _count: { select: { decks: true, quizzes: true, videos: true } },
      },
    }),
    prisma.course.findMany({ where: { userId: user.id }, orderBy: { name: "asc" } }),
  ]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{showArchived ? "Archive" : "Library"}</p>
          <h1 className="mt-1.5 text-[2rem]">Notes</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/app/record" className="btn btn-primary">
            ● Record
          </Link>
          <Link href="/app/upload" className="btn btn-ghost">
            ↑ Upload
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-rule pb-3">
        <FilterChip href="/app/notes" label="All" active={!course && !showArchived} />
        {courses.map((c) => (
          <FilterChip
            key={c.id}
            href={`/app/notes?course=${c.id}`}
            label={c.name}
            active={course === c.id}
            color={COURSE_COLORS[c.color]}
          />
        ))}
        <div className="flex-1" />
        <FilterChip
          href={showArchived ? "/app/notes" : "/app/notes?archived=true"}
          label={showArchived ? "← Back to library" : "Archived"}
          active={showArchived}
        />
      </div>

      {notes.length === 0 ? (
        <Empty
          title={showArchived ? "Nothing archived" : "No notes here yet"}
          body="Record a lecture, upload a reading, or write your own — then let Claude tidy it up and build your study material."
          action={
            <Link href="/app/record" className="btn btn-primary">
              Record a lecture
            </Link>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {notes.map((note) => (
            <Link
              key={note.id}
              href={`/app/notes/${note.id}`}
              className="card group relative overflow-hidden p-4 transition-transform hover:-translate-y-0.5"
            >
              {note.course && (
                <span
                  className="absolute inset-y-0 left-0 w-[3px]"
                  style={{ background: COURSE_COLORS[note.course.color] ?? "var(--accent)" }}
                  aria-hidden
                />
              )}
              <div className="pl-2">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-display text-[17px] font-semibold leading-snug">{note.title}</h2>
                  <span className="shrink-0 font-mono text-[10px] text-faint">
                    {note.updatedAt.toLocaleDateString("en", { day: "numeric", month: "short" })}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 min-h-[2.6em] text-[13.5px] leading-relaxed text-soft">
                  {note.summary ?? "No summary yet — open the note and run Claude over it."}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="chip">{SOURCE_LABEL[note.sourceType] ?? note.sourceType}</span>
                  <span className="chip">{note.wordCount.toLocaleString()}w</span>
                  {note._count.decks > 0 && <span className="chip">{note._count.decks} deck</span>}
                  {note._count.quizzes > 0 && <span className="chip">{note._count.quizzes} quiz</span>}
                  {note._count.videos > 0 && <span className="chip">{note._count.videos} video</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  AUDIO: "recording",
  DOCUMENT: "document",
  MANUAL: "written",
  MIXED: "mixed",
};

function FilterChip({
  href,
  label,
  active,
  color,
}: {
  href: string;
  label: string;
  active: boolean;
  color?: string;
}) {
  return (
    <Link
      href={href}
      className="chip transition-colors"
      style={
        active
          ? { background: "var(--ink)", color: "var(--paper)", borderColor: "var(--ink)" }
          : undefined
      }
    >
      {color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} aria-hidden />}
      {label}
    </Link>
  );
}
