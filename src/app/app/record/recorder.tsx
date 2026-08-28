"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Notice, Spinner } from "@/components/ui";

type Phase = "idle" | "recording" | "paused" | "uploading" | "done" | "error";

export function Recorder({
  courses,
  provider,
}: {
  courses: { id: string; name: string }[];
  provider: string | null;
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState("");
  const [useLive, setUseLive] = useState(!provider);
  const [result, setResult] = useState<{ noteId: string; words: number } | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const raf = useRef<number | null>(null);
  const recognition = useRef<any>(null);
  const liveBuffer = useRef("");

  // Tick the elapsed clock only while actually recording.
  useEffect(() => {
    if (phase !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Warn before navigating away mid-recording.
  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  useEffect(() => () => teardown(), []);

  function teardown() {
    if (raf.current) cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    audioContext.current?.close().catch(() => {});
    try {
      recognition.current?.stop();
    } catch {
      // Already stopped.
    }
  }

  async function start() {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      stream.current = media;

      // Live input meter, so it's obvious the mic is actually picking you up.
      const context = new AudioContext();
      audioContext.current = context;
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(media).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const meter = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) sum += (value - 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / data.length) / 42));
        raf.current = requestAnimationFrame(meter);
      };
      meter();

      const mimeType = pickMimeType();
      const rec = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      rec.start(2000);
      recorder.current = rec;

      if (useLive) startLiveTranscript();

      setSeconds(0);
      setPhase("recording");
    } catch {
      setError("Couldn't reach your microphone. Check the browser's permission prompt and try again.");
      setPhase("error");
    }
  }

  /** Free, on-device transcription via the browser's speech API. It is the
   *  fallback when no transcription key is configured, and a live preview
   *  otherwise. */
  function startLiveTranscript() {
    const SpeechRecognition =
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const engine = new SpeechRecognition();
    engine.continuous = true;
    engine.interimResults = true;
    engine.lang = navigator.language || "en-US";

    engine.onresult = (event: any) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) liveBuffer.current += `${transcript.trim()} `;
        else interim += transcript;
      }
      setLiveText(`${liveBuffer.current}${interim}`);
    };
    // Chrome stops the engine periodically; restart while still recording.
    engine.onend = () => {
      if (recorder.current?.state === "recording") {
        try {
          engine.start();
        } catch {
          // Racing a manual stop.
        }
      }
    };
    engine.start();
    recognition.current = engine;
  }

  function pause() {
    recorder.current?.pause();
    setPhase("paused");
  }

  function resume() {
    recorder.current?.resume();
    setPhase("recording");
  }

  async function stop() {
    const rec = recorder.current;
    if (!rec) return;

    setPhase("uploading");
    const finished = new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks.current, { type: rec.mimeType || "audio/webm" }));
    });
    rec.stop();
    const blob = await finished;
    teardown();

    const capturedLive = liveBuffer.current.trim();

    try {
      // Without a transcription provider, the browser's own transcript becomes
      // the note - the recording is still saved so it can be transcribed later.
      if (!provider) {
        if (!capturedLive) {
          throw new Error(
            "No transcription provider is configured and your browser didn't produce a live transcript. Add a Deepgram, OpenAI or AssemblyAI key, or use Chrome for live capture.",
          );
        }
        const response = await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title || defaultTitle(),
            courseId: courseId || null,
            sourceType: "AUDIO",
            rawText: `## Live transcript\n\n${capturedLive}`,
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setResult({ noteId: data.note.id, words: capturedLive.split(/\s+/).length });
        setPhase("done");
        return;
      }

      const form = new FormData();
      form.append("file", blob, `${slug(title || defaultTitle())}.webm`);
      form.append("title", title || defaultTitle());
      if (courseId) form.append("courseId", courseId);

      const response = await fetch("/api/uploads", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Upload failed");

      setResult({ noteId: data.note.id, words: data.note.wordCount });
      setPhase("done");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong");
      setPhase("error");
    }
  }

  const active = phase === "recording" || phase === "paused";

  if (phase === "done" && result) {
    return (
      <div className="card space-y-4 p-6">
        <Notice tone="success">
          <strong className="font-semibold">Recording saved and transcribed.</strong>
          <div className="mt-1 text-soft">
            {result.words.toLocaleString()} words captured over {formatClock(seconds)}.
          </div>
        </Notice>
        <p className="text-sm text-soft">
          Next: let Claude turn the raw transcript into a structured note, then build flashcards and
          a quiz from it.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-primary"
            onClick={() => router.push(`/app/notes/${result.noteId}`)}
          >
            Open the note
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              setPhase("idle");
              setResult(null);
              setSeconds(0);
              setLiveText("");
              liveBuffer.current = "";
              setTitle("");
            }}
          >
            Record another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <Notice tone="error" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      )}

      {!provider && (
        <Notice tone="info">
          No transcription service is connected, so LearnFlow will use your browser's built-in
          speech recognition (Chrome and Edge). For speaker labels and far better accuracy on
          lecture audio, add a <code className="font-mono text-[12px]">DEEPGRAM_API_KEY</code>.
        </Notice>
      )}

      <div className="card p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="title">
              What is this lecture?
            </label>
            <input
              id="title"
              className="field"
              disabled={active}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={defaultTitle()}
            />
          </div>
          <div>
            <label className="label" htmlFor="course">
              Course
            </label>
            <select
              id="course"
              className="field"
              disabled={active}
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

        {/* Transport */}
        <div className="mt-7 flex flex-col items-center gap-5 border-t border-rule pt-7">
          <div className="flex items-center gap-3">
            {phase === "recording" && (
              <span className="rec-dot h-2.5 w-2.5 rounded-full bg-accent" aria-hidden />
            )}
            <span className="font-mono text-[34px] leading-none tracking-tight">
              {formatClock(seconds)}
            </span>
          </div>

          {/* Input level meter */}
          <div className="flex h-9 w-full max-w-sm items-center justify-center gap-[3px]">
            {Array.from({ length: 36 }).map((_, i) => {
              const distance = Math.abs(i - 17.5) / 17.5;
              const height = active ? Math.max(3, level * 34 * (1 - distance * 0.65)) : 3;
              return (
                <span
                  key={i}
                  className="w-[3px] rounded-full transition-[height] duration-75"
                  style={{
                    height: `${height}px`,
                    background: active ? "var(--accent)" : "var(--rule)",
                    opacity: active ? 0.5 + level * 0.5 : 1,
                  }}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {phase === "idle" || phase === "error" ? (
              <button onClick={start} className="btn btn-primary px-7 py-3 text-[15px]">
                ● Start recording
              </button>
            ) : null}
            {phase === "recording" && (
              <>
                <button onClick={pause} className="btn btn-ghost px-5 py-2.5">
                  ‖ Pause
                </button>
                <button onClick={stop} className="btn btn-ink px-5 py-2.5">
                  ■ Stop and transcribe
                </button>
              </>
            )}
            {phase === "paused" && (
              <>
                <button onClick={resume} className="btn btn-primary px-5 py-2.5">
                  ▶ Resume
                </button>
                <button onClick={stop} className="btn btn-ink px-5 py-2.5">
                  ■ Stop and transcribe
                </button>
              </>
            )}
            {phase === "uploading" && (
              <div className="flex items-center gap-2.5 text-soft">
                <Spinner /> Transcribing — this takes about a minute per 10 minutes of audio…
              </div>
            )}
          </div>

          {phase === "idle" && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-faint">
              <input
                type="checkbox"
                checked={useLive}
                onChange={(e) => setUseLive(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              Show a live transcript while recording
            </label>
          )}
        </div>
      </div>

      {useLive && liveText && (
        <div className="card ruled max-h-72 overflow-y-auto p-5">
          <div className="eyebrow mb-2">Live transcript</div>
          <p className="text-[15px] leading-[1.9] text-soft">{liveText}</p>
        </div>
      )}
    </div>
  );
}

function pickMimeType() {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
}

function formatClock(total: number) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function defaultTitle() {
  return `Lecture — ${new Date().toLocaleDateString("en", { day: "numeric", month: "short" })}`;
}

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "recording";
}
