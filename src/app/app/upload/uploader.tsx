"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Notice, Spinner } from "@/components/ui";

type Item = {
  file: File;
  status: "queued" | "working" | "done" | "error";
  message?: string;
  noteId?: string;
};

const ACCEPT =
  ".pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.rtf,.html,.htm,.mp3,.m4a,.wav,.webm,.ogg,.flac,.aac,.mp4";

export function Uploader({
  courses,
  notes,
}: {
  courses: { id: string; name: string }[];
  notes: { id: string; title: string }[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [noteId, setNoteId] = useState("");
  const [busy, setBusy] = useState(false);

  function add(files: FileList | null) {
    if (!files?.length) return;
    setItems((current) => [
      ...current,
      ...Array.from(files).map((file) => ({ file, status: "queued" as const })),
    ]);
  }

  async function upload() {
    setBusy(true);
    // Sequential, not parallel: transcription is heavy and a queue of ten
    // concurrent uploads is a good way to hit every rate limit at once.
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].status === "done") continue;
      setItems((current) => current.map((item, index) => (index === i ? { ...item, status: "working" } : item)));

      const form = new FormData();
      form.append("file", items[i].file);
      if (noteId) form.append("noteId", noteId);
      else if (courseId) form.append("courseId", courseId);

      try {
        const response = await fetch("/api/uploads", { method: "POST", body: form });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Upload failed");

        setItems((current) =>
          current.map((item, index) =>
            index === i
              ? {
                  ...item,
                  status: "done",
                  noteId: data.note.id,
                  message: `${data.source.characters.toLocaleString()} characters read`,
                }
              : item,
          ),
        );
        // Everything after the first file joins the note it created.
        if (!noteId && data.note?.id) setNoteId(data.note.id);
      } catch (error) {
        setItems((current) =>
          current.map((item, index) =>
            index === i
              ? { ...item, status: "error", message: error instanceof Error ? error.message : "Failed" }
              : item,
          ),
        );
      }
    }
    setBusy(false);
    router.refresh();
  }

  const finished = items.filter((item) => item.status === "done");

  return (
    <div className="space-y-5">
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="note">
            Add to an existing note
          </label>
          <select
            id="note"
            className="field"
            value={noteId}
            onChange={(e) => setNoteId(e.target.value)}
          >
            <option value="">Create a new note</option>
            {notes.map((note) => (
              <option key={note.id} value={note.id}>
                {note.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="course">
            Course {noteId && <span className="normal-case text-faint">(set by the note)</span>}
          </label>
          <select
            id="course"
            className="field"
            disabled={Boolean(noteId)}
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
          >
            <option value="">No course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
        className="flex cursor-pointer flex-col items-center gap-2 border-2 border-dashed px-6 py-14 text-center transition-colors"
        style={{
          borderColor: dragging ? "var(--accent)" : "var(--rule)",
          background: dragging ? "var(--accent-soft)" : "transparent",
        }}
      >
        <div className="text-3xl opacity-30" aria-hidden>
          ↑
        </div>
        <div className="text-[15px] font-semibold">Drop files here, or click to choose</div>
        <div className="max-w-md text-[13px] leading-relaxed text-faint">
          PDF · Word · PowerPoint · Markdown · plain text · HTML · and any common audio format.
          Scanned PDFs need OCR first.
        </div>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <div className="card divide-y divide-rule">
          {items.map((item, index) => (
            <div key={`${item.file.name}-${index}`} className="flex items-center gap-3 px-4 py-3">
              <span className="w-4 text-center text-sm" aria-hidden>
                {item.status === "done" ? "✓" : item.status === "error" ? "✕" : item.status === "working" ? "" : "·"}
              </span>
              {item.status === "working" && <Spinner />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px]">{item.file.name}</div>
                <div className="text-xs text-faint">
                  {(item.file.size / 1024 / 1024).toFixed(1)} MB
                  {item.message ? ` · ${item.message}` : ""}
                </div>
              </div>
              {item.status === "queued" && !busy && (
                <button
                  className="btn btn-quiet"
                  onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {items.some((item) => item.status === "queued") && (
        <button onClick={upload} disabled={busy} className="btn btn-primary w-full py-3">
          {busy ? <Spinner /> : null}
          {busy ? "Processing…" : `Process ${items.filter((i) => i.status === "queued").length} file(s)`}
        </button>
      )}

      {finished.length > 0 && finished[0].noteId && (
        <Notice tone="success">
          <strong className="font-semibold">Done.</strong>{" "}
          <a href={`/app/notes/${finished[0].noteId}`} className="link-underline font-semibold text-ink">
            Open the note
          </a>{" "}
          to have Claude structure it and build your study material.
        </Notice>
      )}
    </div>
  );
}
