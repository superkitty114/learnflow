import { z } from "zod";
import { route, parseBody, ownedNote, HttpError } from "@/lib/api";
import { buildRecapScript } from "@/lib/ai/notes";
import { studyText } from "@/lib/notes";

const Body = z.object({ minutes: z.number().int().min(1).max(15).default(3) });

/** Produces the spoken recap script. The browser reads it aloud with the Web
 *  Speech API, so no text-to-speech vendor is required. */
export const POST = route(async ({ session, req, params }) => {
  const note = await ownedNote(session.userId, params.id);
  const { minutes } = await parseBody(req, Body);
  const text = studyText(note);
  if (!text.trim()) throw new HttpError(400, "This note is empty.");

  const script = await buildRecapScript({ title: note.title, text, minutes });
  return { script, minutes };
});
