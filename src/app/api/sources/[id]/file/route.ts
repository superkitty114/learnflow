import { prisma } from "@/lib/prisma";
import { route, HttpError } from "@/lib/api";
import { getObject } from "@/lib/storage";

/** Serves an uploaded original. Files live outside the web root and are only
 *  ever readable through this ownership-checked route. */
export const GET = route(async ({ session, params }) => {
  const source = await prisma.source.findFirst({
    where: { id: params.id, userId: session.userId },
    select: { storageKey: true, mimeType: true, filename: true },
  });
  if (!source?.storageKey) throw new HttpError(404, "File not found");

  const data = await getObject(source.storageKey).catch(() => {
    throw new HttpError(404, "That file is no longer on disk");
  });

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": source.mimeType || "application/octet-stream",
      "Content-Disposition": `inline; filename="${source.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
});
