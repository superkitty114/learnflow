import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { consumeToken } from "@/lib/tokens";
import { publicRoute, parseBody, HttpError } from "@/lib/api";

const Body = z.object({
  token: z.string().min(10),
  password: z
    .string()
    .min(10, "Use at least 10 characters")
    .max(200)
    .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Include at least one letter and one number"),
});

export const POST = publicRoute(async ({ req }) => {
  const { token, password } = await parseBody(req, Body);
  const user = await consumeToken(token, "PASSWORD_RESET");
  if (!user) throw new HttpError(400, "That reset link is invalid or has expired.");

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        // Completing a reset proves control of the mailbox.
        emailVerified: user.emailVerified ?? new Date(),
      },
    }),
    // Force every existing session to re-authenticate with the new password.
    prisma.session.deleteMany({ where: { userId: user.id } }),
  ]);

  return { ok: true };
});
