/**
 * Environment access in one place. Everything optional is reported through
 * `integrations()` so the UI can tell the user exactly what is and is not wired
 * up instead of failing with an opaque 500.
 */

function str(name: string, fallback = ""): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

export const env = {
  appUrl: str("NEXT_PUBLIC_APP_URL", str("AUTH_URL", "http://localhost:3000")),

  anthropicKey: str("ANTHROPIC_API_KEY"),
  anthropicModel: str("ANTHROPIC_MODEL", "claude-opus-5"),
  /** Required when the API key is identity-linked to an org with workspaces.
   *  Found in the Anthropic Console under the workspace's settings. */
  anthropicWorkspaceId: str("ANTHROPIC_WORKSPACE_ID"),

  transcriptionProvider: str("TRANSCRIPTION_PROVIDER"),
  deepgramKey: str("DEEPGRAM_API_KEY"),
  openaiKey: str("OPENAI_API_KEY"),
  assemblyKey: str("ASSEMBLYAI_API_KEY"),

  higgsfield: {
    credentials:
      str("HIGGSFIELD_CREDENTIALS") ||
      (str("HIGGSFIELD_API_KEY") && str("HIGGSFIELD_API_SECRET")
        ? `${str("HIGGSFIELD_API_KEY")}:${str("HIGGSFIELD_API_SECRET")}`
        : ""),
    baseUrl: str("HIGGSFIELD_BASE_URL", "https://api.higgsfield.ai").replace(/\/$/, ""),
    videoPath: str("HIGGSFIELD_VIDEO_PATH", "/v1/image2video/dop"),
    imagePath: str("HIGGSFIELD_IMAGE_PATH", "/v1/text2image/soul"),
    videoModel: str("HIGGSFIELD_VIDEO_MODEL", "dop-turbo"),
    imageModel: str("HIGGSFIELD_IMAGE_MODEL", "soul"),
  },

  smtp: {
    host: str("SMTP_HOST"),
    port: Number(str("SMTP_PORT", "587")),
    user: str("SMTP_USER"),
    password: str("SMTP_PASSWORD"),
    secure: str("SMTP_SECURE", "false") === "true",
    from: str("EMAIL_FROM", "LearnFlow <no-reply@learnflow.app>"),
  },

  storageDir: str("STORAGE_DIR", "./storage"),
  maxUploadMb: Number(str("MAX_UPLOAD_MB", "200")),

  google: { id: str("AUTH_GOOGLE_ID"), secret: str("AUTH_GOOGLE_SECRET") },
  apple: { id: str("AUTH_APPLE_ID"), secret: str("AUTH_APPLE_SECRET") },
};

export function transcriptionProvider(): "deepgram" | "openai" | "assemblyai" | null {
  const explicit = env.transcriptionProvider.toLowerCase();
  if (explicit === "deepgram" && env.deepgramKey) return "deepgram";
  if (explicit === "openai" && env.openaiKey) return "openai";
  if (explicit === "assemblyai" && env.assemblyKey) return "assemblyai";
  if (explicit) return null;
  if (env.deepgramKey) return "deepgram";
  if (env.openaiKey) return "openai";
  if (env.assemblyKey) return "assemblyai";
  return null;
}

export function integrations() {
  return {
    ai: Boolean(env.anthropicKey),
    transcription: transcriptionProvider(),
    video: Boolean(env.higgsfield.credentials),
    email: Boolean(env.smtp.host),
    google: Boolean(env.google.id && env.google.secret),
    apple: Boolean(env.apple.id && env.apple.secret),
  };
}
