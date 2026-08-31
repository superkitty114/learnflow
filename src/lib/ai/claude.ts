import Anthropic from "@anthropic-ai/sdk";
import type { ZodType } from "zod";
import { env } from "../env";
import { HttpError } from "../api";

let client: Anthropic | null = null;

export function anthropic() {
  if (!env.anthropicKey) {
    throw new HttpError(
      503,
      "Claude isn't connected yet. Add ANTHROPIC_API_KEY to your environment to turn on the AI features.",
    );
  }
  if (!client) {
    client = new Anthropic({
      apiKey: env.anthropicKey,
      // Identity-linked keys must name the workspace the request acts in.
      defaultHeaders: env.anthropicWorkspaceId
        ? { "anthropic-workspace-id": env.anthropicWorkspaceId }
        : undefined,
    });
  }
  return client;
}

/**
 * Turns an SDK error into something the person using the app can act on.
 * Configuration mistakes are by far the most common failure in practice, and a
 * raw 500 tells nobody which key or header is wrong.
 */
export function describeAnthropicError(error: unknown): HttpError {
  if (!(error instanceof Anthropic.APIError)) {
    return new HttpError(502, error instanceof Error ? error.message : "Claude request failed");
  }

  const detail = typeof error.message === "string" ? error.message : "";

  if (detail.includes("anthropic-workspace-id")) {
    return new HttpError(
      503,
      "This Anthropic key is linked to an organisation with workspaces, so it needs a workspace id. Set ANTHROPIC_WORKSPACE_ID in your environment - you'll find it in the Anthropic Console under the workspace's settings.",
    );
  }
  if (error instanceof Anthropic.AuthenticationError) {
    return new HttpError(503, "Anthropic rejected the API key. Check ANTHROPIC_API_KEY.");
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new HttpError(503, "This Anthropic key isn't allowed to use that model or workspace.");
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new HttpError(429, "Anthropic is rate limiting this key. Try again in a moment.");
  }
  if (error.status === 400 && detail.includes("credit balance")) {
    return new HttpError(402, "This Anthropic account is out of credit. Top it up to keep generating.");
  }
  if (error instanceof Anthropic.InternalServerError) {
    return new HttpError(502, "Anthropic had a server error. Try again.");
  }
  return new HttpError(502, `Claude request failed: ${detail.slice(0, 300)}`);
}

export const MODEL = env.anthropicModel || "claude-opus-5";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

type JsonRequest<T> = {
  system: string;
  prompt: string;
  /** JSON Schema handed to the model to constrain its output. */
  schema: Record<string, unknown>;
  /** Zod schema used to validate what actually came back. Written as a
   *  three-arg ZodType so schemas that use `.default()` (input and output
   *  types differ) still infer T from the output side. */
  validator: ZodType<T, any, any>;
  maxTokens?: number;
  effort?: Effort;
  /** Marks the stable prefix of the system prompt as cacheable. */
  cacheSystem?: boolean;
};

/**
 * Asks Claude for a JSON object matching `schema`, then validates it locally
 * before anything downstream sees it. Structured outputs make malformed JSON
 * very unlikely, but the validator means a surprise still fails loudly here
 * rather than corrupting a quiz halfway through a study session.
 */
export async function generateJson<T>({
  system,
  prompt,
  schema,
  validator,
  maxTokens = 32000,
  effort = "high",
  cacheSystem = true,
}: JsonRequest<T>): Promise<T> {
  let message: Anthropic.Message;
  try {
    const stream = anthropic().messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort, format: { type: "json_schema", schema } },
      system: cacheSystem
        ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }]
        : system,
      messages: [{ role: "user", content: prompt }],
    });
    message = await stream.finalMessage();
  } catch (error) {
    throw describeAnthropicError(error);
  }

  if (message.stop_reason === "refusal") {
    throw new HttpError(
      422,
      "Claude declined to answer this one. Try rephrasing, or check the source material.",
    );
  }

  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();

  if (!text) throw new HttpError(502, "Claude returned an empty response - please try again.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(text));
  } catch {
    throw new HttpError(502, "Claude returned output that wasn't valid JSON - please try again.");
  }

  const result = validator.safeParse(parsed);
  if (!result.success) {
    console.error("[claude] schema mismatch", result.error.issues.slice(0, 5));
    throw new HttpError(502, "Claude's response didn't match the expected shape - please try again.");
  }
  return result.data;
}

/** Streams plain prose back to the browser as newline-delimited JSON events. */
export function streamText(options: {
  system: string;
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: Effort;
}) {
  const stream = anthropic().messages.stream({
    model: MODEL,
    max_tokens: options.maxTokens ?? 32000,
    thinking: { type: "adaptive" },
    output_config: { effort: options.effort ?? "high" },
    system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
    messages: options.messages,
  });

  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            send({ type: "delta", text: event.delta.text });
          }
        }
        const final = await stream.finalMessage();
        const text = final.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("");
        send({ type: "done", text, refused: final.stop_reason === "refusal" });
      } catch (error) {
        send({ type: "error", message: describeAnthropicError(error).message });
      } finally {
        controller.close();
      }
    },
  });
}

/** Non-streaming prose helper for short, latency-tolerant calls. */
export async function generateText(options: {
  system: string;
  prompt: string;
  maxTokens?: number;
  effort?: Effort;
}) {
  let message: Anthropic.Message;
  try {
    const stream = anthropic().messages.stream({
      model: MODEL,
      max_tokens: options.maxTokens ?? 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: options.effort ?? "high" },
      system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: options.prompt }],
    });
    message = await stream.finalMessage();
  } catch (error) {
    throw describeAnthropicError(error);
  }
  if (message.stop_reason === "refusal") throw new HttpError(422, "Claude declined this request.");
  return message.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

function stripCodeFence(text: string) {
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(text.trim());
  return fenced ? fenced[1] : text;
}
