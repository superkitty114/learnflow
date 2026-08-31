"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner, Empty, ProgressBar } from "@/components/ui";

type Task = {
  id: string;
  day: number;
  title: string;
  description: string;
  estMinutes: number;
  kind: string;
  done: boolean;
  noteId: string | null;
  noteTitle: string | null;
};

type Plan = {
  id: string;
  title: string;
  courseName: string | null;
  examDate: string | null;
  createdAt: string;
  tasks: Task[];
};

const KIND_GLYPH: Record<string, string> = {
  review: "✎",
  flashcards: "⟳",
  quiz: "◈",
  watch: "▶",
  read: "▤",
};

export function PlanBoard({
  plans,
  courses,
  enabled,
}: {
  plans: Plan[];
  courses: { id: string; name: string }[];
  enabled: boolean;
}) {
  const router = useRouter();
  const [courseId, setCourseId] = useState("");
  const [examDate, setExamDate] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rationale, setRationale] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setError(null);

    const response = await fetch("/api/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseId: courseId || null,
        examDate: examDate ? new Date(`${examDate}T09:00:00`).toISOString() : null,
        minutesPerDay: minutes,
      }),
    });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(data.error);
      return;
    }
    setRationale(data.rationale);
    router.refresh();
  }

  async function toggle(task: Task) {
    await fetch(`/api/plans/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !task.done }),
    });
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="eyebrow">Get ready</p>
        <h1 className="mt-1.5 text-[2rem]">Study plan</h1>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-soft">
          Tell LearnFlow when your exam is and how long you can give it each day. It schedules your
          weakest topics first, spaces every topic across several days, and leads with retrieval
          practice rather than re-reading.
        </p>
      </header>

      <div className="card grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto_auto]">
        <div>
          <label className="label" htmlFor="course">
            Course
          </label>
          <select id="course" className="field" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">Everything</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="exam">
            Exam date
          </label>
          <input
            id="exam"
            type="date"
            className="field"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="minutes">
            Minutes / day
          </label>
          <input
            id="minutes"
            type="number"
            min={15}
            max={480}
            step={15}
            className="field w-28"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          />
        </div>
        <div className="flex items-end">
          <button onClick={generate} disabled={busy || !enabled} className="btn btn-primary w-full py-2.5">
            {busy ? <Spinner /> : null}
            {busy ? "Planning…" : "Build plan"}
          </button>
        </div>
      </div>

      {error && (
        <Notice tone="error" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      )}
      {rationale && <Notice tone="info">{rationale}</Notice>}

      {plans.length === 0 ? (
        <Empty
          title="No plan yet"
          body="Build one and LearnFlow turns your notes and quiz results into a day-by-day schedule you can actually finish."
        />
      ) : (
        plans.map((plan) => {
          const done = plan.tasks.filter((task) => task.done).length;
          const days = [...new Set(plan.tasks.map((task) => task.day))].sort((a, b) => a - b);
          const daysLeft = plan.examDate
            ? Math.max(0, Math.ceil((new Date(plan.examDate).getTime() - Date.now()) / 86400000))
            : null;

          return (
            <section key={plan.id} className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-[1.4rem]">{plan.title}</h2>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {plan.courseName && <span className="chip">{plan.courseName}</span>}
                    {daysLeft !== null && (
                      <span className="chip" style={daysLeft <= 3 ? { color: "var(--accent)" } : undefined}>
                        {daysLeft} days to the exam
                      </span>
                    )}
                    <span className="chip">
                      {done}/{plan.tasks.length} done
                    </span>
                  </div>
                </div>
                <div className="w-40">
                  <ProgressBar value={(done / Math.max(1, plan.tasks.length)) * 100} tone="teal" />
                </div>
              </div>

              <div className="space-y-3">
                {days.map((day) => (
                  <div key={day} className="card overflow-hidden">
                    <div className="flex items-baseline justify-between border-b border-rule bg-sunken px-4 py-2">
                      <span className="font-display text-[15px] font-semibold">
                        {day === 0 ? "Today" : day === 1 ? "Tomorrow" : dayLabel(day)}
                      </span>
                      <span className="font-mono text-[10.5px] text-faint">
                        {plan.tasks
                          .filter((task) => task.day === day)
                          .reduce((sum, task) => sum + task.estMinutes, 0)}{" "}
                        min
                      </span>
                    </div>
                    <div className="divide-y divide-rule">
                      {plan.tasks
                        .filter((task) => task.day === day)
                        .map((task) => (
                          <div key={task.id} className="flex items-start gap-3 px-4 py-3">
                            <button
                              onClick={() => toggle(task)}
                              className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-[2px] border text-[10px]"
                              style={{
                                width: "18px",
                                height: "18px",
                                borderColor: task.done ? "var(--teal)" : "var(--rule)",
                                background: task.done ? "var(--teal)" : "transparent",
                                color: "#fff",
                              }}
                              aria-label={task.done ? "Mark as not done" : "Mark as done"}
                            >
                              {task.done ? "✓" : ""}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div
                                className="text-[14px] font-semibold"
                                style={task.done ? { textDecoration: "line-through", opacity: 0.5 } : undefined}
                              >
                                <span className="mr-1.5 text-faint" aria-hidden>
                                  {KIND_GLYPH[task.kind] ?? "·"}
                                </span>
                                {task.title}
                              </div>
                              <p className="mt-0.5 text-[13px] leading-relaxed text-soft">{task.description}</p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="chip">{task.estMinutes} min</span>
                                {task.noteId && (
                                  <Link href={`/app/notes/${task.noteId}`} className="chip hover:border-accent">
                                    {task.noteTitle}
                                  </Link>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

function dayLabel(day: number) {
  const date = new Date(Date.now() + day * 86400000);
  return date.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "short" });
}
