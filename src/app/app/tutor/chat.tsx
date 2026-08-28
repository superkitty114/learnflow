"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { renderMarkdown } from "@/lib/markdown";
import { Notice, Spinner } from "@/components/ui";

type Citation = { noteId: string; noteTitle: string; chunkIndex: number; heading: string; quote: string };
type Message = { role: "user" | "assistant"; content: string; citations?: Citation[] };

const STARTERS = [
  "Explain this like I've never seen it before",
  "What's most likely to be on the exam?",
  "Give me a worked example",
  "Where are the gaps in my notes?",
];

export function TutorChat({
  notes,
  courses,
  threads,
  initialThread,
  preselectedNoteId,
  enabled,
}: {
  notes: { id: string; title: string }[];
  courses: { id: string; name: string }[];
  threads: { id: string; title: string; noteTitle: string | null; updatedAt: string }[];
  initialThread: { id: string; noteId: string | null; courseId: string | null; messages: Message[] } | null;
  preselectedNoteId: string | null;
  enabled: boolean;
}) {
  const [threadId, setThreadId] = useState<string | null>(initialThread?.id ?? null);
  const [messages, setMessages] = useState<Message[]>(initialThread?.messages ?? []);
  const [scope, setScope] = useState<string>(
    initialThread?.noteId
      ? `note:${initialThread.noteId}`
      : initialThread?.courseId
        ? `course:${initialThread.courseId}`
        : preselectedNoteId
          ? `note:${preselectedNoteId}`
          : "all",
  );
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  async function send(question: string) {
    if (!question.trim() || streaming) return;
    setError(null);
    setInput("");
    setMessages((current) => [...current, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setStreaming(true);

    const [kind, id] = scope.split(":");

    try {
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          threadId,
          noteId: kind === "note" ? id : null,
          courseId: kind === "course" ? id : null,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error((await response.json().catch(() => ({}))).error ?? "The tutor is unavailable");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      let citations: Citation[] = [];

      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === "meta") {
            setThreadId(event.threadId);
            citations = event.citations ?? [];
          } else if (event.type === "delta") {
            text += event.text;
            setMessages((current) => {
              const next = [...current];
              next[next.length - 1] = { role: "assistant", content: text, citations };
              return next;
            });
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong");
      setMessages((current) => current.slice(0, -1));
    } finally {
      setStreaming(false);
    }
  }

  const scopeLabel =
    scope === "all"
      ? "all your notes"
      : scope.startsWith("note:")
        ? (notes.find((n) => n.id === scope.slice(5))?.title ?? "one note")
        : (courses.find((c) => c.id === scope.slice(7))?.name ?? "one course");

  return (
    <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1fr_230px]">
      <div className="flex min-h-[70vh] flex-col space-y-4">
        <header>
          <p className="eyebrow">Ask anything</p>
          <h1 className="mt-1.5 text-[2rem]">Tutor</h1>
          <p className="mt-2 text-[15px] text-soft">
            Grounded in <strong className="text-ink">{scopeLabel}</strong>. Answers cite the exact
            passage they came from, and say so plainly when your notes don't cover something.
          </p>
        </header>

        <select className="field" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">Everything in my library</option>
          {courses.length > 0 && (
            <optgroup label="Courses">
              {courses.map((course) => (
                <option key={course.id} value={`course:${course.id}`}>
                  {course.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Notes">
            {notes.map((note) => (
              <option key={note.id} value={`note:${note.id}`}>
                {note.title}
              </option>
            ))}
          </optgroup>
        </select>

        {error && (
          <Notice tone="error" onDismiss={() => setError(null)}>
            {error}
          </Notice>
        )}

        <div className="flex-1 space-y-4">
          {messages.length === 0 && (
            <div className="card p-6">
              <p className="text-[14.5px] text-soft">
                Ask about anything in your notes — a concept you can't crack, a past-paper question,
                or what to revise first.
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {STARTERS.map((starter) => (
                  <button key={starter} onClick={() => send(starter)} className="chip hover:border-accent">
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message, i) => (
            <div key={i} className={message.role === "user" ? "flex justify-end" : ""}>
              {message.role === "user" ? (
                <div className="max-w-[80%] rounded-[3px] bg-ink px-4 py-2.5 text-[14.5px] text-paper">
                  {message.content}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {message.content ? (
                    <article
                      className="prose-note text-[15px]"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-soft">
                      <Spinner /> Reading your notes…
                    </div>
                  )}

                  {message.citations && message.citations.length > 0 && message.content && (
                    <details className="text-[13px]">
                      <summary className="cursor-pointer text-faint hover:text-accent">
                        {message.citations.length} passage
                        {message.citations.length === 1 ? "" : "s"} from your notes
                      </summary>
                      <div className="mt-2 space-y-2">
                        {message.citations.map((citation, index) => (
                          <div key={index} className="border-l-2 border-rule pl-3">
                            <Link
                              href={`/app/notes/${citation.noteId}`}
                              className="text-[12px] font-semibold hover:text-accent"
                            >
                              [{index + 1}] {citation.noteTitle}
                              {citation.heading ? ` — ${citation.heading}` : ""}
                            </Link>
                            <p className="mt-0.5 text-[12.5px] leading-relaxed text-faint">
                              “{citation.quote}”
                            </p>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={bottom} />
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
          className="sticky bottom-0 flex gap-2 border-t border-rule bg-paper pb-1 pt-3"
        >
          <textarea
            className="field max-h-40 min-h-[46px] resize-none py-3 text-[15px]"
            rows={1}
            placeholder={enabled ? "Ask your tutor…" : "Add ANTHROPIC_API_KEY to use the tutor"}
            disabled={!enabled}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send(input);
              }
            }}
          />
          <button disabled={streaming || !input.trim() || !enabled} className="btn btn-primary px-5">
            {streaming ? <Spinner /> : "Ask"}
          </button>
        </form>
      </div>

      <aside className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="eyebrow">Conversations</div>
          {messages.length > 0 && (
            <button
              onClick={() => {
                setThreadId(null);
                setMessages([]);
              }}
              className="btn btn-quiet text-[11px]"
            >
              + New
            </button>
          )}
        </div>
        {threads.map((thread) => (
          <Link
            key={thread.id}
            href={`/app/tutor?thread=${thread.id}`}
            className="block rounded-[3px] border border-rule px-3 py-2.5 transition-colors hover:bg-sunken"
            style={thread.id === threadId ? { background: "var(--sunken)" } : undefined}
          >
            <div className="line-clamp-2 text-[13px] leading-snug">{thread.title}</div>
            <div className="mt-1 font-mono text-[10px] text-faint">
              {thread.noteTitle ?? "All notes"}
            </div>
          </Link>
        ))}
        {threads.length === 0 && <p className="text-[13px] text-faint">No conversations yet.</p>}
      </aside>
    </div>
  );
}
