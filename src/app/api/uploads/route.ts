import { prisma } from "@/lib/prisma";
import { route, HttpError } from "@/lib/api";
import { env } from "@/lib/env";
import { makeKey, putObject } from "@/lib/storage";
import { extractDocument, isAudio, extensionOf, ACCEPTED_DOCUMENT_TYPES } from "@/lib/ingest/documents";
import { transcribe } from "@/lib/ingest/transcribe";
import { reindexNote } from "@/lib/notes";
import { recordActivity } from "@/lib/gamify";
import { normalizeWhitespace, wordCount } from "@/lib/text";

export const maxDuration = 300;

/**
 * Accepts a lecture recording or a document, stores the original, extracts its
 * text, and attaches the result to a note (creating one when needed).
 *
 * Processing is synchronous: transcription of an hour-long lecture takes a
 * couple of minutes, which one request can carry, and it keeps the deployment
 * to a single service with no queue to operate. If you later move to very long
 * recordings, the Source/Job rows are already shaped for a background worker.
 */
export const POST = route(async ({ session, req }) => {
  const form = await req.formData().catch(() => {
    throw new HttpError(400, "Expected a multipart upload");
  });

  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "No file was attached");

  const noteId = str(form.get("noteId"));
  const courseId = str(form.get("courseId"));
  const providedTitle = str(form.get("title"));

  const sizeMb = file.size / (1024 * 1024);
  if (sizeMb > env.maxUploadMb) {
    throw new HttpError(413, `That file is ${sizeMb.toFixed(0)}MB - the limit is ${env.maxUploadMb}MB.`);
  }
  if (file.size === 0) throw new HttpError(400, "That file is empty");

  const filename = file.name || "upload";
  const audio = isAudio(filename, file.type);

  if (!audio && !(ACCEPTED_DOCUMENT_TYPES as readonly string[]).includes(extensionOf(filename))) {
    throw new HttpError(
      415,
      `LearnFlow can't read ${extensionOf(filename) || "that file"}. Supported documents: ${ACCEPTED_DOCUMENT_TYPES.join(", ")}. Audio: any common recording format.`,
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const storageKey = makeKey(session.userId, filename);
  await putObject(storageKey, buffer);

  // Resolve the note this upload belongs to before doing expensive work, so a
  // failure leaves a note with a visible error rather than an orphan blob.
  const note = noteId
    ? await prisma.note.findFirst({ where: { id: noteId, userId: session.userId } })
    : await prisma.note.create({
        data: {
          userId: session.userId,
          courseId: courseId || null,
          title: providedTitle || stripExtension(filename),
          sourceType: audio ? "AUDIO" : "DOCUMENT",
          status: audio ? "TRANSCRIBING" : "READY",
        },
      });

  if (!note) throw new HttpError(404, "Note not found");

  const source = await prisma.source.create({
    data: {
      userId: session.userId,
      noteId: note.id,
      kind: audio ? "AUDIO" : "FILE",
      filename,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      storageKey,
      status: "PROCESSING",
    },
  });

  try {
    let extracted = "";
    let durationSec: number | null = null;
    let pageCount: number | null = null;
    let provider: string | null = null;

    if (audio) {
      const result = await transcribe(buffer, filename, file.type);
      extracted = result.text;
      durationSec = result.durationSec || null;
      provider = result.provider;

      if (result.segments.length) {
        await prisma.transcriptSegment.createMany({
          data: result.segments.map((segment, index) => ({
            sourceId: source.id,
            index,
            startMs: segment.startMs,
            endMs: segment.endMs,
            speaker: segment.speaker,
            text: segment.text,
          })),
        });
      }
    } else {
      const result = await extractDocument(buffer, filename, file.type);
      extracted = result.text;
      pageCount = result.pageCount ?? null;
      provider = result.kind;
    }

    if (!extracted.trim()) throw new HttpError(422, "No text could be read from that file.");

    await prisma.source.update({
      where: { id: source.id },
      data: { extractedText: extracted, status: "READY", durationSec, pageCount, provider },
    });

    // Append to the note rather than replacing: a note can be built from a
    // recording plus the lecturer's slides plus the student's own typing.
    const heading = audio ? `## Transcript — ${filename}` : `## ${filename}`;
    const appended = normalizeWhitespace(
      [note.rawText, `${heading}\n\n${extracted}`].filter((part) => part.trim()).join("\n\n"),
    );

    const updated = await prisma.note.update({
      where: { id: note.id },
      data: {
        rawText: appended,
        wordCount: wordCount(appended),
        status: "READY",
        sourceType: note.rawText.trim() ? "MIXED" : audio ? "AUDIO" : "DOCUMENT",
        error: null,
      },
    });

    await reindexNote(note.id);
    await recordActivity(session.userId, audio ? "transcript_ready" : "document_imported", {
      minutes: durationSec ? Math.round(durationSec / 60) : 0,
      meta: { noteId: note.id, sourceId: source.id },
    });

    return {
      note: { id: updated.id, title: updated.title, wordCount: updated.wordCount },
      source: {
        id: source.id,
        filename,
        kind: source.kind,
        durationSec,
        pageCount,
        provider,
        characters: extracted.length,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Processing failed";
    await prisma.source.update({
      where: { id: source.id },
      data: { status: "ERROR", error: message.slice(0, 500) },
    });
    await prisma.note.update({
      where: { id: note.id },
      data: { status: note.rawText.trim() ? "READY" : "ERROR", error: message.slice(0, 500) },
    });
    throw error;
  }
});

function str(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

function stripExtension(filename: string) {
  return filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim() || "Untitled note";
}
