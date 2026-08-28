import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { issueToken } from "@/lib/tokens";
import { sendVerificationEmail } from "@/lib/mail";
import { publicRoute, parseBody, HttpError } from "@/lib/api";

const Body = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(80),
  email: z.string().trim().toLowerCase().email("That doesn't look like an email address"),
  password: z
    .string()
    .min(10, "Use at least 10 characters")
    .max(200)
    .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Include at least one letter and one number"),
  timezone: z.string().default("UTC"),
});

export const POST = publicRoute(async ({ req }) => {
  const { name, email, password, timezone } = await parseBody(req, Body);

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing?.passwordHash) {
    // Don't confirm which addresses are registered. An unverified account can
    // still be nudged with a fresh link.
    if (!existing.emailVerified) {
      const token = await issueToken(existing.id, "EMAIL_VERIFY");
      await sendVerificationEmail(email, existing.name, verifyUrl(token));
    }
    return { ok: true, message: "Check your inbox to confirm your address." };
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = existing
    ? // The address already exists via Google/Apple - attach a password to it.
      await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash, name: existing.name ?? name, timezone },
      })
    : await prisma.user.create({ data: { name, email, passwordHash, timezone } });

  if (user.emailVerified) {
    return { ok: true, message: "Your account is ready - sign in with your new password." };
  }

  const token = await issueToken(user.id, "EMAIL_VERIFY");
  const { delivered } = await sendVerificationEmail(email, name, verifyUrl(token));

  return {
    ok: true,
    message: delivered
      ? "Check your inbox to confirm your address."
      : "Account created. SMTP isn't configured, so the confirmation link was printed to the server console.",
  };
});

function verifyUrl(token: string) {
  if (!env.appUrl) throw new HttpError(500, "NEXT_PUBLIC_APP_URL is not set");
  return `${env.appUrl.replace(/\/$/, "")}/verify-email?token=${encodeURIComponent(token)}`;
}
