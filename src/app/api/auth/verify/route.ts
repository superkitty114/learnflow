import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { consumeToken } from "@/lib/tokens";
import { publicRoute, parseBody, HttpError } from "@/lib/api";

const Body = z.object({ token: z.string().min(10) });

export const POST = publicRoute(async ({ req }) => {
  const { token } = await parseBody(req, Body);
  const user = await consumeToken(token, "EMAIL_VERIFY");

  if (!user) {
    throw new HttpError(400, "That confirmation link is invalid or has expired. Request a new one below.");
  }

  if (!user.emailVerified) {
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
  }

  return { ok: true, email: user.email };
});
