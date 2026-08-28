import mammoth from "mammoth";
import { HttpError } from "../api";
import { normalizeWhitespace } from "../text";

export type Extraction = { text: string; pageCount?: number; kind: string };

export const ACCEPTED_DOCUMENT_TYPES = [
  ".pdf",
  ".docx",
  ".pptx",
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".rtf",
  ".html",
  ".htm",
] as const;

export const ACCEPTED_AUDIO_TYPES = [
  ".webm",
  ".mp3",
  ".m4a",
  ".mp4",
  ".wav",
  ".ogg",
  ".flac",
  ".aac",
] as const;

export function extensionOf(filename: string) {
  const match = /\.[a-z0-9]+$/i.exec(filename.trim());
  return match ? match[0].toLowerCase() : "";
}

export function isAudio(filename: string, mimeType = "") {
  return (
    mimeType.startsWith("audio/") ||
    mimeType.startsWith("video/") ||
    (ACCEPTED_AUDIO_TYPES as readonly string[]).includes(extensionOf(filename))
  );
}

/** Pulls plain text out of an uploaded document, per format. */
export async function extractDocument(
  buffer: Buffer,
  filename: string,
  mimeType = "",
): Promise<Extraction> {
  const ext = extensionOf(filename);

  if (ext === ".pdf" || mimeType === "application/pdf") return extractPdf(buffer);
  if (ext === ".docx") return extractDocx(buffer);
  if (ext === ".pptx") return extractPptx(buffer);
  if (ext === ".html" || ext === ".htm") {
    return { text: stripHtml(buffer.toString("utf8")), kind: "html" };
  }
  if (ext === ".rtf") return { text: stripRtf(buffer.toString("utf8")), kind: "rtf" };
  if ([".txt", ".md", ".markdown", ".csv", ""].includes(ext) || mimeType.startsWith("text/")) {
    return { text: normalizeWhitespace(buffer.toString("utf8")), kind: "text" };
  }

  throw new HttpError(
    415,
    `LearnFlow can't read ${ext || "that file type"} yet. Supported: ${ACCEPTED_DOCUMENT_TYPES.join(", ")}.`,
  );
}

async function extractPdf(buffer: Buffer): Promise<Extraction> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text, totalPages } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [String(text)];

  const body = pages
    .map((page, i) => {
      const clean = normalizeWhitespace(dehyphenate(page));
      return clean ? `## Page ${i + 1}\n\n${clean}` : "";
    })
    .filter(Boolean)
    .join("\n\n");

  if (!body.trim()) {
    throw new HttpError(
      422,
      "That PDF has no extractable text - it's probably a scan. Run it through OCR first, or paste the text in directly.",
    );
  }
  return { text: body, pageCount: totalPages, kind: "pdf" };
}

async function extractDocx(buffer: Buffer): Promise<Extraction> {
  // mammoth's markdown writer is deprecated, so convert to HTML and reduce
  // that to markdown ourselves - this keeps headings, lists and tables, which
  // the note structure and retrieval chunking both depend on.
  const { value } = await mammoth.convertToHtml({ buffer });
  const text = normalizeWhitespace(htmlToMarkdown(value));
  if (!text) throw new HttpError(422, "That Word document appears to be empty.");
  return { text, kind: "docx" };
}

/** Reduces the small subset of HTML mammoth emits to markdown. */
function htmlToMarkdown(html: string) {
  return decodeXml(
    html
      .replace(/<\/?(?:span|a|div|section|article)[^>]*>/gi, "")
      .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, body: string) => `\n\n${"#".repeat(Number(level))} ${strip(body)}\n\n`)
      .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_, body: string) => `**${strip(body)}**`)
      .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_, body: string) => `_${strip(body)}_`)
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, body: string) => `\n- ${strip(body)}`)
      .replace(/<\/?(?:ul|ol)[^>]*>/gi, "\n")
      .replace(/<th[^>]*>([\s\S]*?)<\/th>/gi, (_, body: string) => `| ${strip(body)} `)
      .replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, (_, body: string) => `| ${strip(body)} `)
      .replace(/<\/tr>/gi, "|\n")
      // Mark table boundaries so the first row can be promoted to a header.
      .replace(/<table[^>]*>/gi, "\n\u0000TABLE\n")
      .replace(/<\/table>/gi, "\n\u0000ENDTABLE\n")
      .replace(/<\/?(?:thead|tbody|tr)[^>]*>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, ""),
  ).replace(/\u0000TABLE\n([\s\S]*?)\u0000ENDTABLE/g, (_, block: string) => addHeaderRule(block));
}

/** Markdown tables need a separator row under the header; Word has no notion
 *  of one, so the first row is promoted. */
function addHeaderRule(block: string) {
  const rows = block.split("\n").filter((row) => row.trim().startsWith("|"));
  if (rows.length < 2) return rows.join("\n");
  const columns = rows[0].split("|").filter((cell) => cell.trim()).length;
  return [rows[0], `|${" --- |".repeat(columns)}`, ...rows.slice(1)].join("\n");
}

function strip(html: string) {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

/** PPTX is a zip of XML; pull the text runs out slide by slide. */
async function extractPptx(buffer: Buffer): Promise<Extraction> {
  const unzipper = await import("unzipper");
  const directory = await unzipper.Open.buffer(buffer);

  const slides = directory.files
    .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.path))
    .sort((a, b) => slideNumber(a.path) - slideNumber(b.path));

  const notes = new Map<number, string>();
  for (const file of directory.files) {
    const match = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/.exec(file.path);
    if (!match) continue;
    notes.set(Number(match[1]), textFromSlideXml((await file.buffer()).toString("utf8")));
  }

  const sections: string[] = [];
  for (const slide of slides) {
    const number = slideNumber(slide.path);
    const body = textFromSlideXml((await slide.buffer()).toString("utf8"));
    const speaker = notes.get(number);
    if (!body && !speaker) continue;
    sections.push(
      [`## Slide ${number}`, body, speaker ? `_Speaker notes:_ ${speaker}` : ""].filter(Boolean).join("\n\n"),
    );
  }

  if (!sections.length) throw new HttpError(422, "No text found in that presentation.");
  return { text: sections.join("\n\n"), pageCount: slides.length, kind: "pptx" };
}

function slideNumber(path: string) {
  const match = /(\d+)\.xml$/.exec(path);
  return match ? Number(match[1]) : 0;
}

function textFromSlideXml(xml: string) {
  const runs = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1]).trim());
  return normalizeWhitespace(runs.filter(Boolean).join("\n"));
}

/** PDFs break words across lines with hyphens; rejoin them. */
function dehyphenate(text: string) {
  return text.replace(/([a-z])-\n([a-z])/g, "$1$2");
}

function stripHtml(html: string) {
  const withoutHead = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const withBreaks = withoutHead
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n");
  return normalizeWhitespace(decodeXml(withBreaks.replace(/<[^>]+>/g, " ")));
}

function stripRtf(rtf: string) {
  return normalizeWhitespace(
    rtf
      .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\par[d]?/g, "\n")
      .replace(/\{\\\*[^}]*\}/g, " ")
      .replace(/\\[a-z]+-?\d*\s?/gi, " ")
      .replace(/[{}]/g, " "),
  );
}

function decodeXml(text: string) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}
