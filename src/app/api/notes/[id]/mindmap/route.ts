import { route, ownedNote, HttpError } from "@/lib/api";
import { buildMindMap, mindMapToMermaid } from "@/lib/ai/notes";
import { studyText } from "@/lib/notes";

export const POST = route(async ({ session, params }) => {
  const note = await ownedNote(session.userId, params.id);
  const text = studyText(note);
  if (!text.trim()) throw new HttpError(400, "This note is empty.");

  const map = await buildMindMap({ title: note.title, text });
  return { map, mermaid: mindMapToMermaid(map) };
});
