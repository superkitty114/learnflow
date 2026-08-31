import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { route, parseBody, HttpError } from "@/lib/api";

const Update = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  timezone: z.string().max(64).optional(),
});

export const PATCH = route(async ({ session, req }) => {
  const data = await parseBody(req, Update);
  const user = await prisma.user.update({
    where: { id: session.userId },
    data,
    select: { name: true, timezone: true },
  });
  return { user };
});

const ChangePassword = z.object({
  current: z.string().min(1),
  next: z
    .string()
    .min(10, "Use at least 10 characters")
    .max(200)
    .refine((p) => /[a-zA-Z]/.test(p) && /[0-9]/.test(p), "Include at least one letter and one number"),
});

export const PUT = route(async ({ session, req }) => {
  const { current, next } = await parseBody(req, ChangePassword);
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true },
  });

  if (!user?.passwordHash) {
    throw new HttpError(
      400,
      "This account signs in with Google or Apple. Use the password reset flow to set one.",
    );
  }
  if (!(await bcrypt.compare(current, user.passwordHash))) {
    throw new HttpError(403, "That current password isn't right.");
  }

  await prisma.user.update({
    where: { id: session.userId },
    data: { passwordHash: await bcrypt.hash(next, 12) },
  });
  return { ok: true };
});

/** Full account deletion. Cascades remove every note, file record and result. */
export const DELETE = route(async ({ session, req }) => {
  const confirm = new URL(req.url).searchParams.get("confirm");
  if (confirm !== session.email) {
    throw new HttpError(400, "Type your email address exactly to confirm deletion.");
  }
  await prisma.user.delete({ where: { id: session.userId } });
  return { ok: true };
});
