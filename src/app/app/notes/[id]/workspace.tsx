"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { renderMarkdown } from "@/lib/markdown";
import { Tabs, Notice, Spinner, Modal, ProgressBar, DangerButton } from "@/components/ui";
import { GenerateQuizPanel } from "./generate-quiz";
import { GenerateDeckPanel } from "./generate-deck";
import { ToolsPanel } from "./tools-panel";

type Note = {
  id: string;
  title: string;
  rawText: string;
  enhanced: string | null;
  summary: string | null;
  status: string;
  tags: string;
  wordCount: number;
  courseId: string | null;
  courseName: string | null;
  updatedAt: string;
};

type Props = {
  note: Note;
  keyTerms: { id: string; term: string; definition: string; importance: number }[];
  sources: any[];
  decks: { id: string; title: string; due: number; _count: { cards: number } }[];
  quizzes: { id: string; title: string; mode: string; questionCount: number; lastScore: number | null }[];
  videos: { id: string; title: string; status: string; progress: number; sceneCount: number }[];
  courses: { id: string; name: string }[];
  setup: { ai: boolean; transcription: string | null; video: boolean };
};

type Tab = "note" | "sources" | "study" | "tools";

export function NoteWorkspace(props: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("note");
  const [note, setNote] = useState(props.note);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.enhanced ?? note.rawText);
  const [enhancing, setEnhancing] = useState(false);
  const [streamed, setStreamed] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [digesting, setDigesting] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const body = enhancing ? streamed : (note.enhanced ?? note.rawText);
  const html = useMemo(() => renderMarkdown(body), [body]);
  const hasEnhanced = Boolean(note.enhanced?.trim());

  async function enhance(instructions?: string) {
    if (!props.setup.ai) {
      setError("Claude isn't connected. Add ANTHROPIC_API_KEY to your environment to use this.");
      return;
    }
    setEnhancing(true);
    setStreamed("");
    setError(null);
    setTab("note");

    const controller = new AbortController();
    abort.current = controller;

    try {
      const response = await fetch(`/api/notes/${note.id}/enhance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instructions }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error((await response.json().catch(() => ({}))).error ?? "Couldn't reach Claude");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "delta") {
            text += event.text;
            setStreamed(text);
          } else if (event.type === "done") {
            text = event.text || text;
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }

      // Persist only once the whole note has arrived.
      const saved = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enhanced: text }),
      });
      if (!saved.ok) throw new Error("Claude finished but the note couldn't be saved");

      setNote((current) => ({ ...current, enhanced: text }));
      setDraft(text);
      setEnhancing(false);
      digest();
    } catch (caught) {
      if ((caught as Error).name !== "AbortError") {
        setError(caught instanceof Error ? caught.message : "Enhancement failed");
      }
      setEnhancing(false);
    }
  }

  /** Summary, outline, key terms and tags. Runs automatically after enhancing. */
  async function digest() {
    setDigesting(true);
    try {
      const response = await fetch(`/api/notes/${note.id}/digest`, { method: "POST" });
      if (response.ok) router.refresh();
    } finally {
      setDigesting(false);
    }
  }

  async function save(patch: Partial<Note>) {
    const response = await fetch(`/api/notes/${note.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      setNote((current) => ({ ...current, ...patch }));
      router.refresh();
    }
  }

  async function remove() {
    await fetch(`/api/notes/${note.id}`, { method: "DELETE" });
    router.push("/app/notes");
  }

  const tags = note.tags.split(",").map((t) => t.trim()).filter(Boolean);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="space-y-3">
        <div className="flex items-center gap-2 text-xs text-faint">
          <Link href="/app/notes" className="hover:text-accent">
            Notes
          </Link>
          {note.courseName && (
            <>
              <span aria-hidden>/</span>
              <Link href={`/app/notes?course=${note.courseId}`} className="hover:text-accent">
                {note.courseName}
              </Link>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <input
              className="w-full border-none bg-transparent p-0 font-display text-[2rem] font-semibold leading-tight tracking-tight outline-none"
              value={note.title}
              onChange={(e) => setNote({ ...note, title: e.target.value })}
              onBlur={(e) => e.target.value !== props.note.title && save({ title: e.target.value })}
              aria-label="Note title"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="chip">{note.wordCount.toLocaleString()} words</span>
              {hasEnhanced ? (
                <span className="chip" style={{ borderColor: "var(--teal)", color: "var(--teal)" }}>
                  polished
                </span>
              ) : (
                <span className="chip">raw</span>
              )}
              {tags.map((tag) => (
                <span key={tag} className="chip">
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!enhancing ? (
              <button onClick={() => enhance()} className="btn btn-primary">
                ✦ {hasEnhanced ? "Re-polish with Claude" : "Polish with Claude"}
              </button>
            ) : (
              <button
                onClick={() => {
                  abort.current?.abort();
                  setEnhancing(false);
                }}
                className="btn btn-ghost"
              >
                Stop
              </button>
            )}
            <button onClick={() => setSettingsOpen(true)} className="btn btn-ghost">
              ⋯
            </button>
          </div>
        </div>

        {note.summary && !enhancing && (
          <p className="border-l-2 border-accent bg-accent-soft px-4 py-2.5 text-[14.5px] leading-relaxed">
            {note.summary}
          </p>
        )}
      </header>

      {error && (
        <Notice tone="error" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      )}

      {enhancing && (
        <div className="flex items-center gap-2.5 text-[13.5px] text-soft">
          <Spinner />
          Claude is restructuring your notes and filling in the gaps — additions appear in green.
        </div>
      )}
      {digesting && (
        <div className="flex items-center gap-2.5 text-[13.5px] text-soft">
          <Spinner /> Pulling out key terms and a summary…
        </div>
      )}

      <Tabs<Tab>
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "note", label: "Note" },
          { id: "sources", label: "Sources", badge: props.sources.length },
          {
            id: "study",
            label: "Study",
            badge: props.decks.length + props.quizzes.length + props.videos.length,
          },
          { id: "tools", label: "Tools" },
        ]}
      />

      {tab === "note" && (
        <div className="grid gap-5 lg:grid-cols-[1fr_260px]">
          <div className="card p-6 md:p-8">
            {editing ? (
              <div className="space-y-3">
                <textarea
                  className="field min-h-[60vh] font-mono text-[13.5px] leading-relaxed"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <div className="flex gap-2">
                  <button
                    className="btn btn-primary"
                    onClick={async () => {
                      await save(hasEnhanced ? { enhanced: draft } : { rawText: draft });
                      setEditing(false);
                    }}
                  >
                    Save
                  </button>
                  <button className="btn btn-ghost" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : body.trim() ? (
              <>
                <article className="prose-note" dangerouslySetInnerHTML={{ __html: html }} />
                {!enhancing && (
                  <button
                    onClick={() => {
                      setDraft(note.enhanced ?? note.rawText);
                      setEditing(true);
                    }}
                    className="btn btn-quiet mt-6 border-t border-rule pt-4"
                  >
                    ✎ Edit this note
                  </button>
                )}
              </>
            ) : (
              <div className="py-12 text-center">
                <p className="text-soft">This note is empty.</p>
                <div className="mt-4 flex justify-center gap-2">
                  <Link href="/app/record" className="btn btn-primary">
                    Record a lecture
                  </Link>
                  <Link href="/app/upload" className="btn btn-ghost">
                    Upload a file
                  </Link>
                </div>
              </div>
            )}
          </div>

          <aside className="space-y-4">
            {props.keyTerms.length > 0 ? (
              <div className="card p-4">
                <div className="eyebrow">Key terms</div>
                <dl className="mt-3 space-y-3">
                  {props.keyTerms.map((term) => (
                    <div key={term.id}>
                      <dt className="flex items-baseline gap-1.5 text-[13.5px] font-semibold">
                        {term.term}
                        {term.importance === 3 && (
                          <span className="text-[10px] text-accent" title="Exam critical">
                            ●
                          </span>
                        )}
                      </dt>
                      <dd className="mt-0.5 text-[12.5px] leading-relaxed text-soft">{term.definition}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : (
              body.trim() && (
                <div className="card p-4">
                  <div className="eyebrow">Key terms</div>
                  <p className="mt-2 text-[13px] text-soft">
                    Not extracted yet.
                  </p>
                  <button onClick={digest} disabled={digesting} className="btn btn-ghost mt-3 w-full py-2 text-[13px]">
                    {digesting ? <Spinner /> : null} Extract key terms
                  </button>
                </div>
              )
            )}

            {hasEnhanced && (
              <div className="card p-4 text-[12.5px] leading-relaxed text-soft">
                <div className="eyebrow mb-2">Reading this note</div>
                Blocks marked{" "}
                <strong style={{ color: "var(--teal)" }}>Added by LearnFlow</strong> are Claude's
                additions, not your lecturer's words. Everything else came from your recording or
                files.
              </div>
            )}
          </aside>
        </div>
      )}

      {tab === "sources" && <SourcesTab sources={props.sources} />}

      {tab === "study" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <GenerateDeckPanel noteId={note.id} decks={props.decks} enabled={props.setup.ai} />
          <GenerateQuizPanel noteId={note.id} quizzes={props.quizzes} enabled={props.setup.ai} />
          <div className="lg:col-span-2">
            <VideoPanel noteId={note.id} videos={props.videos} setup={props.setup} />
          </div>
        </div>
      )}

      {tab === "tools" && (
        <ToolsPanel
          noteId={note.id}
          title={note.title}
          body={body}
          enabled={props.setup.ai}
        />
      )}

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Note settings">
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="course">
              Course
            </label>
            <select
              id="course"
              className="field"
              value={note.courseId ?? ""}
              onChange={(e) => save({ courseId: e.target.value || null })}
            >
              <option value="">No course</option>
              {props.courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="tags">
              Tags
            </label>
            <input
              id="tags"
              className="field"
              defaultValue={note.tags}
              onBlur={(e) => save({ tags: e.target.value })}
              placeholder="comma, separated, tags"
            />
          </div>
          <div className="flex items-center justify-between border-t border-rule pt-4">
            <div className="text-[13px] text-soft">
              Deleting removes the note, its transcript, decks, quizzes and videos.
            </div>
            <DangerButton
              onConfirm={remove}
              label="Delete note"
              confirmLabel="Delete permanently"
              className="btn btn-ghost"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}

function SourcesTab({ sources }: { sources: any[] }) {
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);

  if (!sources.length) {
    return (
      <div className="card px-6 py-12 text-center">
        <p className="text-soft">Nothing has been uploaded to this note yet.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link href={`/app/upload`} className="btn btn-primary">
            Upload a file
          </Link>
          <Link href="/app/record" className="btn btn-ghost">
            Record a lecture
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sources.map((source) => (
        <div key={source.id} className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="text-lg opacity-40" aria-hidden>
              {source.kind === "AUDIO" ? "♪" : "▤"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold">{source.filename}</div>
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-faint">
                {[
                  source.provider,
                  source.durationSec ? `${Math.round(source.durationSec / 60)} min` : null,
                  source.pageCount ? `${source.pageCount} pages` : null,
                  `${(source.sizeBytes / 1024 / 1024).toFixed(1)} MB`,
                  source.status !== "READY" ? source.status : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </div>
            <button
              className="btn btn-quiet"
              onClick={() => setOpenId(openId === source.id ? null : source.id)}
            >
              {openId === source.id ? "Hide text" : "View text"}
            </button>
            <a
              href={`/api/sources/${source.id}/file`}
              target="_blank"
              rel="noreferrer"
              className="btn btn-quiet"
            >
              Original
            </a>
            <DangerButton
              label="Remove"
              onConfirm={async () => {
                await fetch(`/api/sources/${source.id}`, { method: "DELETE" });
                router.refresh();
              }}
            />
          </div>

          {source.error && (
            <div className="border-t border-rule bg-accent-soft px-4 py-2.5 text-[13px]">
              {source.error}
            </div>
          )}

          {openId === source.id && (
            <div className="ruled max-h-[50vh] overflow-y-auto border-t border-rule px-5 py-4">
              <pre className="whitespace-pre-wrap font-sans text-[14px] leading-[1.9] text-soft">
                {source.extractedText}
              </pre>
            </div>
          )}
        </div>
      ))}
      <Link href={`/app/upload`} className="btn btn-ghost w-full py-2.5">
        + Add another file to this note
      </Link>
    </div>
  );
}

function VideoPanel({
  noteId,
  videos,
  setup,
}: {
  noteId: string;
  videos: { id: string; title: string; status: string; progress: number; sceneCount: number }[];
  setup: { ai: boolean; video: boolean };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(3);

  async function plan() {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/videos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ noteId, targetMinutes: minutes }),
    });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(data.error);
      return;
    }
    router.push(`/app/video/${data.project.id}`);
  }

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-[17px]">Video explainer</h3>
          <p className="mt-1 max-w-md text-[13.5px] leading-relaxed text-soft">
            Claude splits this note into topics, writes a storyboard with narration and every
            graphic specified, then hands that brief to Higgsfield shot by shot. You review the
            storyboard before anything renders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="field w-auto py-1.5 text-[13px]"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          >
            <option value={1}>1 min</option>
            <option value={2}>2 min</option>
            <option value={3}>3 min</option>
            <option value={5}>5 min</option>
            <option value={8}>8 min</option>
          </select>
          <button onClick={plan} disabled={busy || !setup.ai} className="btn btn-primary">
            {busy ? <Spinner /> : null}
            {busy ? "Planning…" : "Plan an explainer"}
          </button>
        </div>
      </div>

      {!setup.video && (
        <p className="mt-3 text-[12.5px] text-faint">
          Higgsfield isn't connected — you can still plan and storyboard now, and render later once
          you add <code className="font-mono">HIGGSFIELD_CREDENTIALS</code>.
        </p>
      )}

      {error && (
        <div className="mt-3">
          <Notice tone="error" onDismiss={() => setError(null)}>
            {error}
          </Notice>
        </div>
      )}

      {videos.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-rule pt-4">
          {videos.map((video) => (
            <Link
              key={video.id}
              href={`/app/video/${video.id}`}
              className="block rounded-[3px] px-3 py-2.5 transition-colors hover:bg-sunken"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-[14px] font-semibold">{video.title}</span>
                <span className="chip shrink-0">{video.status.toLowerCase()}</span>
              </div>
              {video.status === "RENDERING" && (
                <div className="mt-2">
                  <ProgressBar value={video.progress} />
                </div>
              )}
              <div className="mt-1 text-xs text-faint">{video.sceneCount} scenes</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
