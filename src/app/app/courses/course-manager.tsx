"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, Notice, Spinner, DangerButton, Empty } from "@/components/ui";

type Course = {
  id: string;
  name: string;
  code: string | null;
  term: string | null;
  color: string;
  _count: { notes: number; quizzes: number; decks: number };
};

const COLORS = [
  { id: "violet", hex: "#7c5cff" },
  { id: "sky", hex: "#3b9ae1" },
  { id: "emerald", hex: "#2f9e70" },
  { id: "amber", hex: "#c8942c" },
  { id: "rose", hex: "#c9476c" },
  { id: "cyan", hex: "#1f9ba8" },
];

export function CourseManager({ initial }: { initial: Course[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", term: "", color: "violet" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const response = await fetch("/api/courses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        code: form.code || undefined,
        term: form.term || undefined,
        color: form.color,
      }),
    });

    if (!response.ok) {
      setError((await response.json()).error ?? "Couldn't create that course");
      setBusy(false);
      return;
    }
    setOpen(false);
    setForm({ name: "", code: "", term: "", color: "violet" });
    setBusy(false);
    router.refresh();
  }

  async function remove(id: string) {
    await fetch(`/api/courses/${id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <button onClick={() => setOpen(true)} className="btn btn-primary">
        + New course
      </button>

      {initial.length === 0 ? (
        <Empty
          title="No courses yet"
          body="Create one for each class you're taking. Notes, decks and quizzes then roll up into it."
          action={
            <button onClick={() => setOpen(true)} className="btn btn-primary">
              Create your first course
            </button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {initial.map((course) => {
            const hex = COLORS.find((c) => c.id === course.color)?.hex ?? "#7c5cff";
            return (
              <div key={course.id} className="card relative overflow-hidden p-4">
                <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: hex }} aria-hidden />
                <div className="pl-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-display text-[17px] font-semibold">{course.name}</h2>
                      <div className="mt-0.5 font-mono text-[10.5px] uppercase tracking-wider text-faint">
                        {[course.code, course.term].filter(Boolean).join(" · ") || "No code set"}
                      </div>
                    </div>
                    <DangerButton onConfirm={() => remove(course.id)} label="Delete" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="chip">{course._count.notes} notes</span>
                    <span className="chip">{course._count.decks} decks</span>
                    <span className="chip">{course._count.quizzes} quizzes</span>
                  </div>
                  <Link
                    href={`/app/notes?course=${course.id}`}
                    className="btn btn-ghost mt-3.5 w-full py-2 text-[13px]"
                  >
                    Open notes
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New course">
        <form onSubmit={create} className="space-y-4">
          {error && <Notice tone="error">{error}</Notice>}
          <div>
            <label className="label" htmlFor="name">
              Course name
            </label>
            <input
              id="name"
              required
              autoFocus
              className="field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Organic Chemistry II"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="code">
                Code
              </label>
              <input
                id="code"
                className="field"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="CHEM 232"
              />
            </div>
            <div>
              <label className="label" htmlFor="term">
                Term
              </label>
              <input
                id="term"
                className="field"
                value={form.term}
                onChange={(e) => setForm({ ...form, term: e.target.value })}
                placeholder="Fall 2026"
              />
            </div>
          </div>
          <div>
            <span className="label">Colour</span>
            <div className="flex gap-2">
              {COLORS.map((color) => (
                <button
                  key={color.id}
                  type="button"
                  onClick={() => setForm({ ...form, color: color.id })}
                  className="h-7 w-7 rounded-full transition-transform"
                  style={{
                    background: color.hex,
                    outline: form.color === color.id ? "2px solid var(--ink)" : "none",
                    outlineOffset: "2px",
                  }}
                  aria-label={color.id}
                />
              ))}
            </div>
          </div>
          <button disabled={busy} className="btn btn-primary w-full py-2.5">
            {busy ? <Spinner /> : null}
            Create course
          </button>
        </form>
      </Modal>
    </div>
  );
}
