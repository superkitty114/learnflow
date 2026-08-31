# LearnFlow

A study workspace for students who record their lectures. Capture the class, let Claude turn the
transcript into notes worth revising, then study them with quizzes, spaced-repetition flashcards,
an AI tutor grounded in your own material, and storyboarded video explainers.

Built with Next.js (App Router), Prisma, Auth.js and the Anthropic SDK.

---

## What it does

**Capture**
- Record lectures in the browser (pause/resume, live input meter, optional live transcript)
- Transcription with speaker labels and timestamps via Deepgram, OpenAI Whisper or AssemblyAI
- Upload PDFs, Word documents, PowerPoint decks, Markdown, HTML, RTF, CSV and audio files
- Several sources land in one note, so a recording, the lecturer's slides and your own typing all
  live on one page

**Understand**
- Claude restructures raw material into real notes: headings, tables, formulas, exam-flagged
  sections — and adds the context your lecturer assumed you had
- Every AI addition is wrapped in a labelled callout, so you always know whose words you're
  revising
- Automatic summary, outline, key-term glossary and tags
- Mind map, spoken audio recap, and Markdown/plain-text/PDF export

**Remember**
- Quizzes in six question formats, each grounded in a quoted passage of your notes, each wrong
  answer explained
- Written answers graded against a rubric, with partial credit — not keyword matching
- Exam mode with a server-enforced timer, and a per-question confidence rating that surfaces
  *confident-but-wrong* answers, the gaps most likely to cost you marks
- Per-topic mastery tracking that feeds targeted retakes of your weak areas
- Flashcards on the SM-2 spaced repetition schedule, with flip, write (AI-checked) and match modes
- Study plans that space topics across days, interleave them, and lead with retrieval practice
- AI tutor that answers from your own notes with citations, and says so plainly when your notes
  don't cover something
- Streaks, XP and levels

**Video explainers**
- Claude splits a note into teachable topics with stated learning objectives
- It then storyboards shot by shot: narration, on-screen text, every graphic element specified
  with its purpose, placement and timing, plus the literal prompts for the image and video models
- You review and edit that brief before spending any credits; Higgsfield then renders each scene
  as a keyframe plus a motion pass

---

## Quick start

```bash
npm install
cp .env.example .env         # then fill in AUTH_SECRET (openssl rand -base64 32)
npm run db:push              # creates the SQLite database
npm run db:seed              # optional demo account
npm run dev
```

Open http://localhost:3000.

The seed creates `demo@learnflow.app` / `demopassword2026` with a course, a note and a
ten-card deck, so you can click through the whole app before configuring anything.

**Only `DATABASE_URL` and `AUTH_SECRET` are required to boot.** Every integration below is
optional, and each feature either hides itself or explains exactly which key it needs.

---

## Configuration

| Variable | What it unlocks | Without it |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Note cleanup, quizzes, flashcards, tutor, storyboards, study plans | AI actions return a clear 503 explaining what to add |
| `DEEPGRAM_API_KEY` / `OPENAI_API_KEY` / `ASSEMBLYAI_API_KEY` | Lecture transcription | The recorder falls back to the browser's built-in speech recognition |
| `HIGGSFIELD_CREDENTIALS` | Rendering video explainers | You can still plan and storyboard; rendering is gated |
| `SMTP_HOST` and friends | Confirmation and password-reset email | Emails are printed to the server console, so the flow still works locally |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Google sign-in | The button is hidden |
| `AUTH_APPLE_ID` / `AUTH_APPLE_SECRET` | Apple sign-in | The button is hidden |

`ANTHROPIC_MODEL` defaults to `claude-opus-5`. See `.env.example` for the full list.

**Identity-linked keys.** If your Anthropic key belongs to an organisation that uses workspaces,
every request must name the workspace it acts in, and the API returns
`anthropic-workspace-id is required` until it does. Set `ANTHROPIC_WORKSPACE_ID` to the id from the
Anthropic Console (workspace settings) and it is sent as a default header. A key that isn't
identity-linked needs nothing.

### Transcription

Set `TRANSCRIPTION_PROVIDER` to pick one explicitly, or leave it blank and the first key present
wins (Deepgram → OpenAI → AssemblyAI). Deepgram gives the best results on lecture audio because it
returns speaker diarisation, which becomes speaker-labelled paragraphs in the transcript.

### Higgsfield

Credentials are `KEY_ID:KEY_SECRET`, sent as `Authorization: Key …`. Because Higgsfield's REST
surface has shifted across versions, every path is env-overridable
(`HIGGSFIELD_BASE_URL`, `HIGGSFIELD_VIDEO_PATH`, `HIGGSFIELD_IMAGE_PATH`,
`HIGGSFIELD_VIDEO_MODEL`, `HIGGSFIELD_IMAGE_MODEL`), the client tries both documented request
envelopes, and the response readers accept the several result shapes seen in the wild. If your
account is on a different endpoint, point the env vars at it rather than editing code.

---

## Architecture

```
src/
  app/
    api/              route handlers — every one auth-gated and ownership-checked
    app/              the signed-in application
    login|signup|verify-email|forgot-password|reset-password
  components/         shell, UI kit, auth frame
  lib/
    ai/               Claude prompts and structured-output schemas
      claude.ts       SDK wrapper: JSON generation + validation, text streaming
      notes.ts        note cleanup, digest, mind map, audio recap
      quiz.ts         question generation and rubric grading
      flashcards.ts   deck generation and typed-answer checking
      storyboard.ts   topic planning and the shot-by-shot visual brief
      tutor.ts        retrieval-grounded tutoring
      plan.ts         spaced revision schedules
    ingest/           transcription providers, document text extraction
    auth.ts           Auth.js: credentials + Google + Apple
    api.ts            route wrapper, error mapping, ownership guards
    retrieval.ts      BM25 ranking over note chunks
    sm2.ts            spaced repetition scheduler
    markdown.ts       escape-first Markdown renderer
prisma/schema.prisma  the full data model
tests/                unit tests for the scheduling, retrieval and rendering logic
```

**Structured output.** Anything with a shape — quizzes, decks, storyboards, plans — is generated
with `output_config.format` JSON Schema *and* re-validated locally with Zod, so a surprise fails
loudly at the boundary instead of corrupting a study session halfway through.

**Retrieval without a vector database.** The tutor and search rank note chunks with BM25 in
process. There is no embedding provider and no vector store to run, and your notes never leave the
deployment except as prompt context for the answer itself.

**Rendering one scene per request.** A ten-scene explainer is twenty generation jobs and the better
part of an hour, far past any HTTP timeout. The client asks for the next pending scene repeatedly,
which gives live progress, survives a closed tab, and lets one failed scene be retried without
re-spending credits on the nine that worked.

**Escape-first Markdown.** Note bodies are HTML-escaped before any Markdown is applied, and only
tags the renderer itself emits reach the DOM — so a note containing `<script>` renders as text and
no sanitiser is needed.

---

## Accounts and data

- Email and password (bcrypt, cost 12) with a mandatory email confirmation step
- Google and Apple sign-in, which mark the address confirmed since the provider proved ownership
- Confirmation and reset tokens are single-use, expiring, and stored only as SHA-256 hashes;
  completing a password reset invalidates every existing session
- Registration and reset responses are uniform, so they never reveal whether an address is
  registered
- Every record is scoped to its owner and every read goes through an ownership guard; uploaded
  files live outside the web root and are served only through an authenticated route

---

## Testing

```bash
npm test         # unit tests for SM-2, BM25, Markdown escaping and chunking
npm run typecheck
npm run lint
npm run build
```

The suite covers the logic that quietly decides whether the product works: whether a failed card
comes back soon enough, whether the right passage is retrieved for a question, and whether a note
containing markup can execute it.

---

## Deployment

SQLite is the default so the app runs with no infrastructure. For production:

1. In `prisma/schema.prisma`, change `provider = "sqlite"` to `"postgresql"`
2. Point `DATABASE_URL` at your database and run `npx prisma db push`
3. Set `AUTH_SECRET`, `AUTH_URL` and `NEXT_PUBLIC_APP_URL` to your real domain
4. Swap the filesystem blob store in `src/lib/storage.ts` for S3/R2 — it is a four-function
   interface (`putObject`, `getObject`, `deleteObject`, `objectExists`) and nothing else touches
   the filesystem

The schema deliberately avoids provider-specific features (no native enums, no scalar lists), so
the switch needs no other changes.

Uploads and transcription run inside the request, which suits a long-running Node server. On a
platform with short function timeouts, move the body of `POST /api/uploads` behind the existing
`Job` model and a worker.

---

## Roadmap: subscriptions

Deliberately **not** built yet — the app is free and complete as it stands. The groundwork is in
place: `User.plan` already exists and defaults to `"free"`, and every expensive operation
(transcription, note enhancement, quiz and deck generation, video rendering) already runs through a
single choke point per feature.

When it's time to charge:

1. Add a `Subscription` model (Stripe customer and subscription ids, price, status, period end)
2. Add `src/lib/limits.ts` with a per-plan quota table, and call it from those choke points —
   `POST /api/uploads`, `notes/[id]/enhance`, `/api/quizzes`, `/api/decks`, `/api/videos/[id]/render`
3. Meter usage from the `ActivityLog` rows that are already written on every action
4. Add Stripe Checkout plus a webhook route that keeps `User.plan` in sync
5. Gate the UI on `session.user.plan`, which the JWT already carries

A sketch of where the line might fall: free gets a few hours of transcription and a capped number
of AI generations a month; paid unlocks unlimited notes, longer recordings, exam mode and video
explainers. Video is the one feature with real marginal cost per use, so it belongs above the line.
