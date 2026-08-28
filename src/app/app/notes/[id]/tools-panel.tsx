"use client";

import { useEffect, useRef, useState } from "react";
import { Notice, Spinner } from "@/components/ui";
import { toPlainText } from "@/lib/markdown";

/** Mind map, spoken recap and exports. */
export function ToolsPanel({
  noteId,
  title,
  body,
  enabled,
}: {
  noteId: string;
  title: string;
  body: string;
  enabled: boolean;
}) {
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {error && (
        <div className="lg:col-span-2">
          <Notice tone="error" onDismiss={() => setError(null)}>
            {error}
          </Notice>
        </div>
      )}
      <MindMapCard noteId={noteId} enabled={enabled} onError={setError} />
      <RecapCard noteId={noteId} enabled={enabled} onError={setError} />
      <ExportCard title={title} body={body} />
    </div>
  );
}

function MindMapCard({
  noteId,
  enabled,
  onError,
}: {
  noteId: string;
  enabled: boolean;
  onError: (message: string) => void;
}) {
  const [map, setMap] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function build() {
    setBusy(true);
    const response = await fetch(`/api/notes/${noteId}/mindmap`, { method: "POST" });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      onError(data.error);
      return;
    }
    setMap(data.map);
  }

  return (
    <div className="card p-5">
      <h3 className="font-display text-[17px]">Mind map</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-soft">
        See how the ideas in this note connect, grouped by relationship rather than the order they
        were said.
      </p>

      {map ? (
        <div className="mt-4 space-y-4">
          <div className="text-center">
            <span className="inline-block rounded-full bg-ink px-4 py-1.5 font-display text-[15px] font-semibold text-paper">
              {map.root}
            </span>
          </div>
          <div className="space-y-3">
            {map.branches.map((branch: any, i: number) => (
              <div key={i} className="border-l-2 pl-3.5" style={{ borderColor: BRANCH_COLORS[i % BRANCH_COLORS.length] }}>
                <div className="text-[14px] font-semibold">{branch.label}</div>
                <ul className="mt-1 space-y-0.5">
                  {branch.children.map((child: any, j: number) => (
                    <li key={j} className="text-[13px] text-soft">
                      <span className="text-faint" aria-hidden>
                        ·{" "}
                      </span>
                      {child.label}
                      {child.detail && <span className="text-faint"> — {child.detail}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <button onClick={build} disabled={busy} className="btn btn-ghost w-full py-2 text-[13px]">
            Rebuild
          </button>
        </div>
      ) : (
        <button onClick={build} disabled={busy || !enabled} className="btn btn-primary mt-4 w-full py-2.5">
          {busy ? <Spinner /> : null}
          {busy ? "Mapping…" : "Build mind map"}
        </button>
      )}
    </div>
  );
}

const BRANCH_COLORS = ["#bf3f26", "#12605a", "#a8762a", "#3b9ae1", "#c9476c", "#2f9e70", "#7c5cff"];

function RecapCard({
  noteId,
  enabled,
  onError,
}: {
  noteId: string;
  enabled: boolean;
  onError: (message: string) => void;
}) {
  const [script, setScript] = useState("");
  const [minutes, setMinutes] = useState(3);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  // Cancel any in-flight speech when leaving the page.
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  async function build() {
    setBusy(true);
    const response = await fetch(`/api/notes/${noteId}/recap`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes }),
    });
    const data = await response.json();
    setBusy(false);
    if (!response.ok) {
      onError(data.error);
      return;
    }
    setScript(data.script);
  }

  function speak() {
    if (!("speechSynthesis" in window)) {
      onError("Your browser can't read text aloud. The script below is still yours to read.");
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const speech = new SpeechSynthesisUtterance(script);
    speech.rate = 1.02;
    speech.onend = () => setSpeaking(false);
    utterance.current = speech;
    window.speechSynthesis.speak(speech);
    setSpeaking(true);
  }

  return (
    <div className="card p-5">
      <h3 className="font-display text-[17px]">Audio recap</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-soft">
        A spoken summary for the walk to campus. Your browser reads it aloud — no extra service
        needed.
      </p>

      <div className="mt-4 flex gap-2">
        <select
          className="field w-auto py-2 text-[13px]"
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
        >
          <option value={2}>2 min</option>
          <option value={3}>3 min</option>
          <option value={5}>5 min</option>
          <option value={8}>8 min</option>
        </select>
        <button onClick={build} disabled={busy || !enabled} className="btn btn-primary flex-1 py-2">
          {busy ? <Spinner /> : null}
          {busy ? "Writing…" : script ? "Rewrite" : "Write recap"}
        </button>
      </div>

      {script && (
        <div className="mt-4 space-y-3">
          <button onClick={speak} className="btn btn-ink w-full py-2.5">
            {speaking ? "■ Stop" : "▶ Play recap"}
          </button>
          <div className="ruled max-h-56 overflow-y-auto border-t border-rule pt-3 text-[14px] leading-[1.9] text-soft">
            {script}
          </div>
        </div>
      )}
    </div>
  );
}

function ExportCard({ title, body }: { title: string; body: string }) {
  const [copied, setCopied] = useState<string | null>(null);

  function download(filename: string, content: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1800);
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "note";

  return (
    <div className="card p-5">
      <h3 className="font-display text-[17px]">Export</h3>
      <p className="mt-1 text-[13.5px] leading-relaxed text-soft">
        Take your notes with you — they're yours, in open formats.
      </p>

      <div className="mt-4 grid gap-2">
        <button
          onClick={() => download(`${slug}.md`, body, "text/markdown")}
          className="btn btn-ghost w-full py-2 text-[13px]"
        >
          ↓ Download as Markdown
        </button>
        <button
          onClick={() => download(`${slug}.txt`, toPlainText(body), "text/plain")}
          className="btn btn-ghost w-full py-2 text-[13px]"
        >
          ↓ Download as plain text
        </button>
        <button onClick={() => copy("markdown", body)} className="btn btn-ghost w-full py-2 text-[13px]">
          {copied === "markdown" ? "✓ Copied" : "⧉ Copy markdown"}
        </button>
        <button onClick={() => window.print()} className="btn btn-ghost w-full py-2 text-[13px]">
          ⎙ Print or save as PDF
        </button>
      </div>
    </div>
  );
}
