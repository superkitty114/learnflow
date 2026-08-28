"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Notice, Spinner, ProgressBar } from "@/components/ui";

type Topic = {
  id: string;
  index: number;
  title: string;
  summary: string;
  learningObjective: string;
  keyPoints: string[];
};

type Graphic = { element: string; purpose: string; placement: string; timing: string };

type Scene = {
  id: string;
  index: number;
  topicId: string | null;
  narration: string;
  onScreenText: string;
  visualDirection: string;
  graphics: Graphic[];
  cameraMotion: string;
  transition: string;
  durationSec: number;
  imagePrompt: string;
  motionPrompt: string;
  negativePrompt: string;
  status: string;
  keyframeUrl: string | null;
  videoUrl: string | null;
  error: string | null;
};

export function VideoStudio({
  project,
  topics,
  scenes: initialScenes,
  videoEnabled,
}: {
  project: any;
  topics: Topic[];
  scenes: Scene[];
  videoEnabled: boolean;
}) {
  const router = useRouter();
  const [scenes, setScenes] = useState(initialScenes);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderStatus, setRenderStatus] = useState("");
  const [openScene, setOpenScene] = useState<string | null>(null);
  const cancelled = useRef(false);

  const ready = scenes.filter((scene) => scene.status === "READY");
  const totalSeconds = scenes.reduce((sum, scene) => sum + scene.durationSec, 0);

  async function buildStoryboard() {
    setBusy("storyboard");
    setError(null);
    const response = await fetch(`/api/videos/${project.id}/storyboard`, { method: "POST" });
    const data = await response.json();
    setBusy(null);
    if (!response.ok) {
      setError(data.error);
      return;
    }
    router.refresh();
  }

  /**
   * Renders one scene per request, in order. The server picks the next pending
   * scene, so closing this tab mid-render just pauses it - pressing render
   * again resumes exactly where it stopped.
   */
  async function render(sceneId?: string) {
    setRendering(true);
    setError(null);
    cancelled.current = false;

    for (;;) {
      if (cancelled.current) break;

      const pending = scenes.filter((s) => s.status !== "READY").length;
      setRenderStatus(
        sceneId ? "Re-rendering that scene…" : `Rendering — ${pending} scene${pending === 1 ? "" : "s"} to go`,
      );

      const response = await fetch(`/api/videos/${project.id}/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sceneId: sceneId ?? null }),
      });
      const data = await response.json();

      if (!response.ok) {
        setError(data.error);
        break;
      }

      if (data.scene) {
        setScenes((current) =>
          current.map((scene) => (scene.id === data.scene.id ? { ...scene, ...data.scene, graphics: scene.graphics } : scene)),
        );
      }

      if (data.done || sceneId) break;
    }

    setRendering(false);
    setRenderStatus("");
    router.refresh();
  }

  async function saveScene(sceneId: string, patch: Partial<Scene>) {
    const response = await fetch(`/api/videos/${project.id}/scenes/${sceneId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (response.ok) {
      setScenes((current) => current.map((scene) => (scene.id === sceneId ? { ...scene, ...patch } : scene)));
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-faint">
          <Link href="/app/notes" className="hover:text-accent">
            Notes
          </Link>
          <span aria-hidden>/</span>
          <Link href={`/app/notes/${project.noteId}`} className="hover:text-accent">
            {project.noteTitle}
          </Link>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Video explainer</p>
            <h1 className="mt-1.5 text-[2rem]">{project.title}</h1>
          </div>
          <span className="chip">{project.status.toLowerCase()}</span>
        </div>
        {project.throughLine && scenes.length === 0 && (
          <p className="text-[15px] leading-relaxed text-soft">{project.throughLine}</p>
        )}
      </header>

      {error && (
        <Notice tone="error" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      )}

      {/* Pipeline state */}
      <ol className="card grid gap-3 p-5 sm:grid-cols-3">
        <Step n={1} label="Topics" done={topics.length > 0} detail={`${topics.length} topics`} />
        <Step
          n={2}
          label="Storyboard"
          done={scenes.length > 0}
          detail={scenes.length ? `${scenes.length} scenes · ${totalSeconds}s` : "not written yet"}
        />
        <Step
          n={3}
          label="Render"
          done={scenes.length > 0 && ready.length === scenes.length}
          detail={scenes.length ? `${ready.length}/${scenes.length} rendered` : "—"}
        />
      </ol>

      {/* Stage 1 output */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg">Topics</h2>
          <span className="font-mono text-[11px] text-faint">
            {project.targetSeconds}s target · {project.audience}
          </span>
        </div>
        <div className="space-y-2">
          {topics.map((topic) => (
            <div key={topic.id} className="card p-4">
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-[11px] text-accent">
                  {String(topic.index + 1).padStart(2, "0")}
                </span>
                <h3 className="font-display text-[16px] font-semibold">{topic.title}</h3>
              </div>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-soft">{topic.summary}</p>
              <p className="mt-2 text-[13px] text-teal">
                <span className="eyebrow">Objective — </span>
                {topic.learningObjective}
              </p>
              {topic.keyPoints.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {topic.keyPoints.map((point, i) => (
                    <span key={i} className="chip">
                      {point}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {scenes.length === 0 && (
          <button onClick={buildStoryboard} disabled={busy === "storyboard"} className="btn btn-primary w-full py-3">
            {busy === "storyboard" ? <Spinner /> : null}
            {busy === "storyboard" ? "Directing the storyboard…" : "Write the storyboard →"}
          </button>
        )}
      </section>

      {/* Stage 2 output: the exact brief Higgsfield will receive */}
      {scenes.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg">Storyboard</h2>
            <div className="flex gap-2">
              <button onClick={buildStoryboard} disabled={Boolean(busy) || rendering} className="btn btn-quiet">
                {busy === "storyboard" ? <Spinner /> : null} Rewrite storyboard
              </button>
            </div>
          </div>

          <p className="text-[13.5px] leading-relaxed text-soft">
            This is exactly what Higgsfield will be told to make, scene by scene. Edit anything
            before you spend credits — the prompts below are sent verbatim.
          </p>

          <div className="space-y-2.5">
            {scenes.map((scene) => (
              <SceneCard
                key={scene.id}
                scene={scene}
                topic={topics.find((t) => t.id === scene.topicId) ?? null}
                open={openScene === scene.id}
                onToggle={() => setOpenScene(openScene === scene.id ? null : scene.id)}
                onSave={(patch) => saveScene(scene.id, patch)}
                onRerender={() => render(scene.id)}
                canRender={videoEnabled && !rendering}
              />
            ))}
          </div>
        </section>
      )}

      {/* Stage 3 */}
      {scenes.length > 0 && (
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg">Render</h2>
              <p className="mt-0.5 text-[13px] text-soft">
                Each scene is a keyframe plus a motion pass — around a minute per scene.
              </p>
            </div>
            {ready.length < scenes.length ? (
              rendering ? (
                <button
                  onClick={() => {
                    cancelled.current = true;
                  }}
                  className="btn btn-ghost"
                >
                  Stop after this scene
                </button>
              ) : (
                <button onClick={() => render()} disabled={!videoEnabled} className="btn btn-primary px-6 py-2.5">
                  {ready.length ? "Resume rendering" : "Render all scenes"}
                </button>
              )
            ) : (
              <span className="chip" style={{ color: "var(--teal)", borderColor: "var(--teal)" }}>
                all scenes rendered
              </span>
            )}
          </div>

          {!videoEnabled && (
            <Notice tone="info">
              Higgsfield isn't connected. Add{" "}
              <code className="font-mono text-[12px]">HIGGSFIELD_CREDENTIALS</code> (in the form
              <code className="font-mono text-[12px]"> KEY_ID:KEY_SECRET</code>) and this storyboard
              renders as-is — nothing above needs redoing.
            </Notice>
          )}

          {rendering && (
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 text-[13.5px] text-soft">
                <Spinner /> {renderStatus}
              </div>
              <ProgressBar value={(ready.length / scenes.length) * 100} />
            </div>
          )}

          {ready.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {ready.map((scene) => (
                <figure key={scene.id} className="space-y-1.5">
                  <video
                    src={scene.videoUrl ?? undefined}
                    poster={scene.keyframeUrl ?? undefined}
                    controls
                    playsInline
                    className="w-full rounded-[3px] border border-rule bg-sunken"
                  />
                  <figcaption className="text-[12px] leading-snug text-faint">
                    <span className="font-mono">{String(scene.index + 1).padStart(2, "0")}</span>{" "}
                    {scene.narration.slice(0, 90)}
                    {scene.narration.length > 90 ? "…" : ""}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          {ready.length === scenes.length && (
            <div className="border-t border-rule pt-4">
              <div className="eyebrow mb-2">Full narration script</div>
              <p className="whitespace-pre-wrap text-[14px] leading-[1.9] text-soft">
                {scenes.map((scene) => scene.narration).join("\n\n")}
              </p>
              <p className="mt-3 text-[12.5px] text-faint">
                Clips are rendered per scene. Download them from the players above and stitch them
                in any editor, or play them through in order here.
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Step({ n, label, done, detail }: { n: number; label: string; done: boolean; detail: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px]"
        style={{
          background: done ? "var(--teal)" : "var(--sunken)",
          color: done ? "#fff" : "var(--ink-faint)",
        }}
      >
        {done ? "✓" : n}
      </span>
      <div>
        <div className="text-[13.5px] font-semibold">{label}</div>
        <div className="text-[11.5px] text-faint">{detail}</div>
      </div>
    </li>
  );
}

function SceneCard({
  scene,
  topic,
  open,
  onToggle,
  onSave,
  onRerender,
  canRender,
}: {
  scene: Scene;
  topic: Topic | null;
  open: boolean;
  onToggle: () => void;
  onSave: (patch: Partial<Scene>) => void;
  onRerender: () => void;
  canRender: boolean;
}) {
  const [draft, setDraft] = useState(scene);
  const dirty =
    draft.narration !== scene.narration ||
    draft.imagePrompt !== scene.imagePrompt ||
    draft.motionPrompt !== scene.motionPrompt ||
    draft.onScreenText !== scene.onScreenText;

  const statusColor: Record<string, string> = {
    READY: "var(--teal)",
    ERROR: "var(--accent)",
    RENDERING: "var(--gold)",
    PENDING: "var(--ink-faint)",
  };

  return (
    <div className="card overflow-hidden">
      <button onClick={onToggle} className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-sunken">
        <span className="mt-0.5 font-mono text-[11px] text-accent">
          {String(scene.index + 1).padStart(2, "0")}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px]">{scene.narration}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="chip">{scene.durationSec}s</span>
            <span className="chip">{scene.graphics.length} graphics</span>
            {topic && <span className="chip">{topic.title}</span>}
            {scene.onScreenText && <span className="chip">“{scene.onScreenText}”</span>}
          </span>
        </span>
        <span
          className="shrink-0 font-mono text-[10px] uppercase tracking-wider"
          style={{ color: statusColor[scene.status] ?? "var(--ink-faint)" }}
        >
          {scene.status.toLowerCase()}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-rule px-4 py-4">
          {scene.error && <Notice tone="error">{scene.error}</Notice>}

          {scene.keyframeUrl && (
            // Keyframes are served from Higgsfield's CDN, whose host isn't
            // known ahead of time, so next/image's remotePatterns can't cover
            // it. A plain img is correct here.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={scene.keyframeUrl}
              alt={`Keyframe for scene ${scene.index + 1}`}
              className="w-full rounded-[3px] border border-rule"
            />
          )}

          <Field
            label="Narration (voiceover)"
            value={draft.narration}
            onChange={(narration) => setDraft({ ...draft, narration })}
            rows={3}
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">On-screen text</label>
              <input
                className="field text-[13.5px]"
                value={draft.onScreenText}
                onChange={(e) => setDraft({ ...draft, onScreenText: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Camera</label>
              <input className="field text-[13.5px]" value={scene.cameraMotion} readOnly />
            </div>
          </div>

          <div>
            <div className="eyebrow mb-1.5">Graphics brief — what Higgsfield must draw</div>
            <div className="space-y-2">
              {scene.graphics.map((graphic, i) => (
                <div key={i} className="border-l-2 px-3 py-2" style={{ borderColor: "var(--teal)" }}>
                  <div className="text-[13.5px] font-semibold">{graphic.element}</div>
                  <div className="mt-0.5 text-[12.5px] leading-relaxed text-soft">{graphic.purpose}</div>
                  <div className="mt-1 font-mono text-[10.5px] uppercase tracking-wider text-faint">
                    {[graphic.placement, graphic.timing].filter(Boolean).join(" · ")}
                  </div>
                </div>
              ))}
              {scene.graphics.length === 0 && (
                <p className="text-[13px] text-faint">No separate graphics — the shot carries itself.</p>
              )}
            </div>
          </div>

          <div>
            <div className="eyebrow mb-1.5">Visual direction</div>
            <p className="text-[13.5px] leading-relaxed text-soft">{scene.visualDirection}</p>
          </div>

          <Field
            label="Keyframe prompt (sent to the image model)"
            value={draft.imagePrompt}
            onChange={(imagePrompt) => setDraft({ ...draft, imagePrompt })}
            rows={4}
            mono
          />
          <Field
            label="Motion prompt (sent to the video model)"
            value={draft.motionPrompt}
            onChange={(motionPrompt) => setDraft({ ...draft, motionPrompt })}
            rows={2}
            mono
          />

          {scene.negativePrompt && (
            <div>
              <div className="eyebrow mb-1">Negative prompt</div>
              <p className="font-mono text-[12px] text-faint">{scene.negativePrompt}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 border-t border-rule pt-3">
            <button
              onClick={() =>
                onSave({
                  narration: draft.narration,
                  imagePrompt: draft.imagePrompt,
                  motionPrompt: draft.motionPrompt,
                  onScreenText: draft.onScreenText,
                })
              }
              disabled={!dirty}
              className="btn btn-ink"
            >
              Save changes
            </button>
            {canRender && (
              <button onClick={onRerender} className="btn btn-ghost">
                {scene.status === "READY" ? "Re-render this scene" : "Render this scene"}
              </button>
            )}
            {scene.videoUrl && (
              <a href={scene.videoUrl} target="_blank" rel="noreferrer" className="btn btn-quiet">
                Open clip ↗
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  rows = 3,
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  mono?: boolean;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <textarea
        className={`field text-[13.5px] leading-relaxed ${mono ? "font-mono text-[12.5px]" : ""}`}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
