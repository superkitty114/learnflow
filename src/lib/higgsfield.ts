import { env } from "./env";
import { HttpError } from "./api";

/**
 * Higgsfield REST client.
 *
 * Higgsfield's generation API is asynchronous: you POST a job, get back a
 * request id, and poll until it reports `completed` with media URLs. Their
 * REST surface has moved a couple of times (the v2 client renamed the request
 * envelope and the status path), so every path and the request envelope key are
 * env-overridable and the response readers accept the shapes we have seen in
 * the wild rather than assuming one. See README "Higgsfield" for how to point
 * these at a different endpoint without touching code.
 */

const POLL_INTERVAL_MS = 4000;
const DEFAULT_TIMEOUT_MS = 8 * 60 * 1000;

export type JobStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw";

export type JobResult = {
  id: string;
  status: JobStatus;
  url: string | null;
  raw: unknown;
  error: string | null;
};

export function videoEnabled() {
  return Boolean(env.higgsfield.credentials);
}

function headers() {
  if (!env.higgsfield.credentials) {
    throw new HttpError(
      503,
      "Higgsfield isn't connected. Add HIGGSFIELD_CREDENTIALS (KEY_ID:KEY_SECRET) to generate video explainers.",
    );
  }
  return {
    Authorization: `Key ${env.higgsfield.credentials}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

async function post(path: string, params: Record<string, unknown>) {
  const url = `${env.higgsfield.baseUrl}${path}`;

  // The documented envelope is `params`; the newer JS client sends `input`.
  // Try the documented one, and fall back once if the API rejects the shape.
  for (const key of ["params", "input"] as const) {
    const response = await fetch(url, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ [key]: params }),
    });

    if (response.ok) return response.json();

    const body = await response.text();
    if (response.status === 401 || response.status === 403) {
      throw new HttpError(502, "Higgsfield rejected the credentials. Check HIGGSFIELD_CREDENTIALS.");
    }
    if (response.status === 429) {
      throw new HttpError(429, "Higgsfield is rate limiting this account. Try again shortly.");
    }
    const retryable = response.status === 400 || response.status === 422;
    if (!retryable || key === "input") {
      throw new HttpError(502, `Higgsfield request failed (${response.status}): ${body.slice(0, 400)}`);
    }
  }
  throw new HttpError(502, "Higgsfield request failed");
}

function readRequestId(payload: any): string {
  const id =
    payload?.id ??
    payload?.request_id ??
    payload?.requestId ??
    payload?.generation_id ??
    payload?.generationId ??
    payload?.data?.id ??
    payload?.jobs?.[0]?.id;
  if (!id) throw new HttpError(502, "Higgsfield did not return a request id");
  return String(id);
}

/** Digs a media URL out of whichever result envelope came back. */
export function readMediaUrl(payload: any): string | null {
  const candidates = [
    payload?.results?.raw?.url,
    payload?.results?.[0]?.url,
    payload?.result?.url,
    payload?.video?.url,
    payload?.image?.url,
    payload?.output?.url,
    payload?.url,
    payload?.jobs?.[0]?.results?.raw?.url,
    payload?.jobs?.[0]?.results?.url,
    payload?.jobs?.[0]?.url,
    payload?.data?.url,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) return candidate;
  }
  return null;
}

function readStatus(payload: any): JobStatus {
  const raw = String(
    payload?.status ?? payload?.state ?? payload?.jobs?.[0]?.status ?? "in_progress",
  ).toLowerCase();
  if (["completed", "complete", "succeeded", "success", "done"].includes(raw)) return "completed";
  if (["failed", "error", "cancelled", "canceled"].includes(raw)) return "failed";
  if (raw === "nsfw" || raw === "moderated") return "nsfw";
  if (["queued", "pending", "created", "accepted"].includes(raw)) return "queued";
  return "in_progress";
}

export async function fetchStatus(requestId: string): Promise<JobResult> {
  const paths = [`/v1/requests/${requestId}`, `/v1/requests/${requestId}/status`];
  let lastError = "";

  for (const path of paths) {
    const response = await fetch(`${env.higgsfield.baseUrl}${path}`, { headers: headers() });
    if (!response.ok) {
      lastError = `${response.status} ${(await response.text()).slice(0, 200)}`;
      continue;
    }
    const payload = await response.json();
    const status = readStatus(payload);
    return {
      id: requestId,
      status,
      url: status === "completed" ? readMediaUrl(payload) : null,
      raw: payload,
      error:
        status === "failed"
          ? String(payload?.error ?? payload?.message ?? "Generation failed")
          : status === "nsfw"
            ? "Higgsfield's content filter rejected this scene. Edit the visual brief and retry."
            : null,
    };
  }
  throw new HttpError(502, `Could not read Higgsfield job status: ${lastError}`);
}

async function waitFor(requestId: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<JobResult> {
  const deadline = Date.now() + timeoutMs;
  let result = await fetchStatus(requestId);
  while (Date.now() < deadline) {
    if (result.status === "completed" || result.status === "failed" || result.status === "nsfw") {
      return result;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    result = await fetchStatus(requestId);
  }
  return { ...result, status: "failed", error: "Timed out waiting for Higgsfield" };
}

/** Generates the still keyframe a scene's motion is applied to. */
export async function generateKeyframe(input: {
  prompt: string;
  negativePrompt?: string;
  aspectRatio?: string;
  seed?: number;
}) {
  const payload = await post(env.higgsfield.imagePath, {
    model: env.higgsfield.imageModel,
    prompt: input.prompt,
    negative_prompt: input.negativePrompt || undefined,
    aspect_ratio: input.aspectRatio ?? "16:9",
    seed: input.seed,
    quality: "1080p",
  });
  return waitFor(readRequestId(payload));
}

/** Animates a keyframe into the scene's clip. */
export async function generateSceneVideo(input: {
  prompt: string;
  imageUrl: string;
  negativePrompt?: string;
  durationSec?: number;
  seed?: number;
}) {
  const payload = await post(env.higgsfield.videoPath, {
    model: env.higgsfield.videoModel,
    prompt: input.prompt,
    negative_prompt: input.negativePrompt || undefined,
    duration: input.durationSec ?? 5,
    seed: input.seed,
    input_images: [{ type: "image_url", image_url: input.imageUrl }],
  });
  return waitFor(readRequestId(payload));
}

/** Text-to-video, for scenes that do not need a controlled keyframe. */
export async function generateTextVideo(input: {
  prompt: string;
  negativePrompt?: string;
  durationSec?: number;
  seed?: number;
}) {
  const payload = await post(env.higgsfield.videoPath, {
    model: env.higgsfield.videoModel,
    prompt: input.prompt,
    negative_prompt: input.negativePrompt || undefined,
    duration: input.durationSec ?? 5,
    seed: input.seed,
  });
  return waitFor(readRequestId(payload));
}
