import Link from "next/link";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { levelFromXp, dayKey } from "@/lib/gamify";
import { integrations } from "@/lib/env";
import { Stat, ProgressBar, Empty } from "@/components/ui";

export const metadata = { title: "Desk" };
export const dynamic = "force-dynamic";

export default async function Desk() {
  const user = await requireUser();
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [notes, dueCards, newCards, attempts, activity, weakest, tasks, setupState] = await Promise.all([
    prisma.note.findMany({
      where: { userId: user.id, archived: false },
      orderBy: { updatedAt: "desc" },
      take: 6,
      select: {
        id: true,
        title: true,
        summary: true,
        status: true,
        wordCount: true,
        updatedAt: true,
        course: { select: { name: true, color: true } },
      },
    }),
    prisma.flashcard.count({ where: { userId: user.id, state: { dueAt: { lte: now } } } }),
    prisma.flashcard.count({ where: { userId: user.id, state: { is: null } } }),
    prisma.quizAttempt.findMany({
      where: { userId: user.id, submittedAt: { not: null } },
      orderBy: { submittedAt: "desc" },
      take: 5,
      select: {
        id: true,
        score: true,
        maxScore: true,
        submittedAt: true,
        quiz: { select: { id: true, title: true } },
      },
    }),
    prisma.activityLog.findMany({
      where: { userId: user.id, createdAt: { gte: weekAgo } },
      select: { createdAt: true, minutes: true },
    }),
    prisma.topicMastery.findMany({
      where: { userId: user.id, attempts: { gte: 2 }, mastery: { lt: 0.8 } },
      orderBy: { mastery: "asc" },
      take: 5,
      select: { topic: true, mastery: true, noteId: true },
    }),
    prisma.studyTask.findMany({
      where: { userId: user.id, done: false },
      orderBy: { day: "asc" },
      take: 4,
      include: { plan: { select: { title: true } } },
    }),
    Promise.resolve(integrations()),
  ]);

  const level = levelFromXp(user.xp);
  const noteCount = await prisma.note.count({ where: { userId: user.id, archived: false } });

  // Seven-day activity, in the user's own timezone.
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getTime() - (6 - i) * 24 * 60 * 60 * 1000);
    return { key: dayKey("UTC", date), label: date.toLocaleDateString("en", { weekday: "narrow" }), minutes: 0 };
  });
  for (const entry of activity) {
    const bucket = days.find((d) => d.key === dayKey("UTC", entry.createdAt));
    if (bucket) bucket.minutes += entry.minutes;
  }
  const peak = Math.max(20, ...days.map((d) => d.minutes));

  const averagePercent = attempts.length
    ? Math.round(
        (attempts.reduce((sum, a) => sum + (a.maxScore ? a.score / a.maxScore : 0), 0) / attempts.length) * 100,
      )
    : null;

  const missing = [
    !setupState.ai && { label: "Connect Claude", detail: "ANTHROPIC_API_KEY unlocks notes, quizzes, cards and storyboards." },
    !setupState.transcription && { label: "Connect transcription", detail: "Add a Deepgram, OpenAI or AssemblyAI key to transcribe recordings." },
  ].filter(Boolean) as { label: string; detail: string }[];

  return (
    <div className="mx-auto max-w-5xl space-y-9">
      <header className="rise">
        <p className="eyebrow">
          {now.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long" })}
        </p>
        <h1 className="mt-2 text-[2.1rem]">
          {greeting()}, {user.name?.split(" ")[0] ?? "there"}.
        </h1>
        <p className="mt-2 text-[15px] text-soft">
          {dueCards > 0
            ? `${dueCards} card${dueCards === 1 ? "" : "s"} are due for review.`
            : noteCount === 0
              ? "Start by recording a lecture or uploading a reading."
              : "Nothing due right now — good time to take a quiz or make a new note."}
        </p>
      </header>

      {missing.length > 0 && (
        <div className="card space-y-3 px-5 py-4">
          <div className="eyebrow">Finish setting up</div>
          {missing.map((item) => (
            <div key={item.label} className="text-sm">
              <strong className="font-semibold">{item.label}.</strong>{" "}
              <span className="text-soft">{item.detail}</span>
            </div>
          ))}
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Streak" value={`${user.streakCount}d`} hint={user.streakCount > 0 ? "Keep it going" : "Study today to start"} />
        <Stat label="Level" value={level.level} hint={`${level.into}/${level.needed} XP`} />
        <Stat label="Due now" value={dueCards} hint={`${newCards} new`} />
        <Stat label="Quiz average" value={averagePercent === null ? "—" : `${averagePercent}%`} hint="Last 5 attempts" />
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-6">
          <div>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-lg">Recent notes</h2>
              <Link href="/app/notes" className="text-xs text-faint hover:text-accent">
                All notes →
              </Link>
            </div>

            {notes.length === 0 ? (
              <Empty
                title="No notes yet"
                body="Record a lecture, upload a PDF or slide deck, or type notes yourself. Everything for one class lives on one page."
                action={
                  <div className="flex gap-2">
                    <Link href="/app/record" className="btn btn-primary">
                      Record a lecture
                    </Link>
                    <Link href="/app/upload" className="btn btn-ghost">
                      Upload a file
                    </Link>
                  </div>
                }
              />
            ) : (
              <div className="divide-y divide-rule overflow-hidden rounded-[4px] border border-rule bg-raised">
                {notes.map((note) => (
                  <Link
                    key={note.id}
                    href={`/app/notes/${note.id}`}
                    className="block px-4 py-3.5 transition-colors hover:bg-sunken"
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate font-display text-[16px] font-semibold">{note.title}</span>
                      <span className="shrink-0 font-mono text-[10px] text-faint">
                        {note.updatedAt.toLocaleDateString("en", { day: "numeric", month: "short" })}
                      </span>
                    </div>
                    {note.summary && (
                      <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-soft">{note.summary}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {note.course && <span className="chip">{note.course.name}</span>}
                      <span className="chip">{note.wordCount.toLocaleString()} words</span>
                      {note.status !== "READY" && <span className="chip">{note.status.toLowerCase()}</span>}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {attempts.length > 0 && (
            <div>
              <h2 className="mb-3 text-lg">Recent tests</h2>
              <div className="divide-y divide-rule overflow-hidden rounded-[4px] border border-rule bg-raised">
                {attempts.map((attempt) => {
                  const percent = attempt.maxScore ? Math.round((attempt.score / attempt.maxScore) * 100) : 0;
                  return (
                    <Link
                      key={attempt.id}
                      href={`/app/quiz/${attempt.quiz.id}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-sunken"
                    >
                      <span className="truncate text-[14px]">{attempt.quiz.title}</span>
                      <span
                        className="shrink-0 font-mono text-[13px] font-semibold"
                        style={{ color: percent >= 80 ? "var(--teal)" : percent >= 60 ? "var(--gold)" : "var(--accent)" }}
                      >
                        {percent}%
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-6">
          <div className="card px-4 py-4">
            <div className="eyebrow">This week</div>
            <div className="mt-3.5 flex h-20 items-end gap-1.5">
              {days.map((day) => (
                <div key={day.key} className="flex flex-1 flex-col items-center gap-1.5">
                  <div
                    className="w-full rounded-[2px] transition-all"
                    style={{
                      height: `${Math.max(3, (day.minutes / peak) * 68)}px`,
                      background: day.minutes ? "var(--accent)" : "var(--rule)",
                      opacity: day.minutes ? 0.85 : 1,
                    }}
                    title={`${day.minutes} min`}
                  />
                  <span className="font-mono text-[9px] text-faint">{day.label}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 border-t border-rule pt-2.5 text-xs text-soft">
              {days.reduce((sum, d) => sum + d.minutes, 0)} minutes studied
            </div>
          </div>

          {weakest.length > 0 && (
            <div className="card px-4 py-4">
              <div className="eyebrow">Weakest topics</div>
              <div className="mt-3 space-y-2.5">
                {weakest.map((topic) => (
                  <div key={`${topic.noteId}-${topic.topic}`}>
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px]">{topic.topic}</span>
                      <span className="font-mono text-[10px] text-faint">
                        {Math.round(topic.mastery * 100)}%
                      </span>
                    </div>
                    <ProgressBar value={topic.mastery * 100} tone="accent" />
                  </div>
                ))}
              </div>
              {weakest[0]?.noteId && (
                <Link
                  href={`/app/notes/${weakest[0].noteId}`}
                  className="btn btn-ghost mt-3.5 w-full py-2 text-[13px]"
                >
                  Drill these
                </Link>
              )}
            </div>
          )}

          {tasks.length > 0 && (
            <div className="card px-4 py-4">
              <div className="eyebrow">Study plan</div>
              <div className="mt-3 space-y-2.5">
                {tasks.map((task) => (
                  <div key={task.id} className="text-[13px]">
                    <div className="font-semibold">{task.title}</div>
                    <div className="text-xs text-faint">
                      Day {task.day} · {task.estMinutes} min
                    </div>
                  </div>
                ))}
              </div>
              <Link href="/app/plan" className="btn btn-ghost mt-3.5 w-full py-2 text-[13px]">
                Open plan
              </Link>
            </div>
          )}

          <div className="card px-4 py-4">
            <div className="eyebrow">Quick capture</div>
            <div className="mt-3 grid gap-2">
              <Link href="/app/record" className="btn btn-primary w-full py-2 text-[13px]">
                ● Record a lecture
              </Link>
              <Link href="/app/upload" className="btn btn-ghost w-full py-2 text-[13px]">
                ↑ Upload notes or slides
              </Link>
              <Link href="/app/tutor" className="btn btn-ghost w-full py-2 text-[13px]">
                ✦ Ask the tutor
              </Link>
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return "Still up";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
