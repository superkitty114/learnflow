import { env, transcriptionProvider } from "../env";
import { HttpError } from "../api";

export type Segment = { startMs: number; endMs: number; speaker: string | null; text: string };
export type Transcript = { text: string; segments: Segment[]; durationSec: number; provider: string };

/**
 * Speech-to-text with a provider adapter per service. Anthropic's API does not
 * transcribe audio, so this is the one place LearnFlow reaches for a different
 * vendor - pick whichever you already pay for and set its key.
 */
export async function transcribe(
  audio: Buffer,
  filename: string,
  mimeType: string,
): Promise<Transcript> {
  const provider = transcriptionProvider();
  if (!provider) {
    throw new HttpError(
      503,
      "No transcription provider is configured. Set DEEPGRAM_API_KEY, OPENAI_API_KEY or ASSEMBLYAI_API_KEY - or use the live browser transcription option, which needs no key.",
    );
  }
  if (provider === "deepgram") return transcribeDeepgram(audio, mimeType);
  if (provider === "openai") return transcribeOpenAI(audio, filename, mimeType);
  return transcribeAssembly(audio, mimeType);
}

// --- Deepgram ----------------------------------------------------------------

async function transcribeDeepgram(audio: Buffer, mimeType: string): Promise<Transcript> {
  const params = new URLSearchParams({
    model: "nova-3",
    smart_format: "true",
    punctuate: "true",
    paragraphs: "true",
    diarize: "true",
    utterances: "true",
  });

  const response = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
    method: "POST",
    headers: { Authorization: `Token ${env.deepgramKey}`, "Content-Type": mimeType || "audio/webm" },
    body: new Uint8Array(audio),
  });

  if (!response.ok) {
    throw new HttpError(502, `Deepgram failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  }

  const data: any = await response.json();
  const alternative = data?.results?.channels?.[0]?.alternatives?.[0];
  const utterances: any[] = data?.results?.utterances ?? [];

  const segments: Segment[] = utterances.map((u) => ({
    startMs: Math.round((u.start ?? 0) * 1000),
    endMs: Math.round((u.end ?? 0) * 1000),
    speaker: u.speaker === undefined ? null : `Speaker ${Number(u.speaker) + 1}`,
    text: String(u.transcript ?? "").trim(),
  }));

  const text = segments.length
    ? renderSegments(segments)
    : String(alternative?.transcript ?? "").trim();

  return {
    text,
    segments,
    durationSec: Math.round(data?.metadata?.duration ?? 0),
    provider: "deepgram",
  };
}

// --- OpenAI Whisper ----------------------------------------------------------

async function transcribeOpenAI(audio: Buffer, filename: string, mimeType: string): Promise<Transcript> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType || "audio/webm" }), filename);
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");

  const response = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.openaiKey}` },
    body: form,
  });

  if (!response.ok) {
    throw new HttpError(502, `Whisper failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  }

  const data: any = await response.json();
  const segments: Segment[] = (data.segments ?? []).map((s: any) => ({
    startMs: Math.round((s.start ?? 0) * 1000),
    endMs: Math.round((s.end ?? 0) * 1000),
    speaker: null,
    text: String(s.text ?? "").trim(),
  }));

  return {
    text: String(data.text ?? "").trim(),
    segments,
    durationSec: Math.round(data.duration ?? 0),
    provider: "openai-whisper",
  };
}

// --- AssemblyAI --------------------------------------------------------------

async function transcribeAssembly(audio: Buffer, mimeType: string): Promise<Transcript> {
  const upload = await fetch("https://api.assemblyai.com/v2/upload", {
    method: "POST",
    headers: { authorization: env.assemblyKey, "content-type": mimeType || "application/octet-stream" },
    body: new Uint8Array(audio),
  });
  if (!upload.ok) {
    throw new HttpError(502, `AssemblyAI upload failed (${upload.status})`);
  }
  const { upload_url } = (await upload.json()) as { upload_url: string };

  const created = await fetch("https://api.assemblyai.com/v2/transcript", {
    method: "POST",
    headers: { authorization: env.assemblyKey, "content-type": "application/json" },
    body: JSON.stringify({ audio_url: upload_url, speaker_labels: true, punctuate: true, format_text: true }),
  });
  if (!created.ok) throw new HttpError(502, `AssemblyAI job failed (${created.status})`);
  const job = (await created.json()) as { id: string };

  const deadline = Date.now() + 20 * 60 * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const poll = await fetch(`https://api.assemblyai.com/v2/transcript/${job.id}`, {
      headers: { authorization: env.assemblyKey },
    });
    const data: any = await poll.json();
    if (data.status === "error") throw new HttpError(502, `AssemblyAI: ${data.error}`);
    if (data.status !== "completed") continue;

    const segments: Segment[] = (data.utterances ?? []).map((u: any) => ({
      startMs: u.start ?? 0,
      endMs: u.end ?? 0,
      speaker: u.speaker ? `Speaker ${u.speaker}` : null,
      text: String(u.text ?? "").trim(),
    }));

    return {
      text: segments.length ? renderSegments(segments) : String(data.text ?? "").trim(),
      segments,
      durationSec: Math.round((data.audio_duration ?? 0) as number),
      provider: "assemblyai",
    };
  }
  throw new HttpError(504, "AssemblyAI timed out");
}

/** Merges consecutive utterances by the same speaker into readable paragraphs. */
function renderSegments(segments: Segment[]) {
  const paragraphs: string[] = [];
  let speaker: string | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (!buffer.length) return;
    paragraphs.push(speaker ? `**${speaker}:** ${buffer.join(" ")}` : buffer.join(" "));
    buffer = [];
  };

  for (const segment of segments) {
    if (segment.speaker !== speaker) {
      flush();
      speaker = segment.speaker;
    }
    if (segment.text) buffer.push(segment.text);
  }
  flush();
  return paragraphs.join("\n\n");
}
