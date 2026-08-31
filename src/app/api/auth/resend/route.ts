import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { issueToken } from "@/lib/tokens";
import { sendVerificationEmail } from "@/lib/mail";
import { publicRoute, parseBody } from "@/lib/api";

const Body = z.object({ email: z.string().trim().toLowerCase().email() });

// Deliberately uniform response: never reveal whether an address is registered.
const REPLY = { ok: true, message: "If that address needs confirming, a new link is on its way." };

export const POST = publicRoute(async ({ req }) => {
  const { email } = await parseBody(req, Body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.emailVerified) return REPLY;

  const token = await issueToken(user.id, "EMAIL_VERIFY");
  await sendVerificationEmail(
    email,
    user.name,
    `${env.appUrl.replace(/\/$/, "")}/verify-email?token=${encodeURIComponent(token)}`,
  );
  return REPLY;
});
