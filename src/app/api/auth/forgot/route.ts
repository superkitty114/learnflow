import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { issueToken } from "@/lib/tokens";
import { sendPasswordResetEmail } from "@/lib/mail";
import { publicRoute, parseBody } from "@/lib/api";

const Body = z.object({ email: z.string().trim().toLowerCase().email() });

const REPLY = { ok: true, message: "If that address has an account, a reset link is on its way." };

export const POST = publicRoute(async ({ req }) => {
  const { email } = await parseBody(req, Body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return REPLY;

  const token = await issueToken(user.id, "PASSWORD_RESET");
  await sendPasswordResetEmail(
    email,
    `${env.appUrl.replace(/\/$/, "")}/reset-password?token=${encodeURIComponent(token)}`,
  );
  return REPLY;
});
