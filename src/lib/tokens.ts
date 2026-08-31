import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { prisma } from "./prisma";

export type TokenType = "EMAIL_VERIFY" | "PASSWORD_RESET";

const TTL_MS: Record<TokenType, number> = {
  EMAIL_VERIFY: 24 * 60 * 60 * 1000,
  PASSWORD_RESET: 60 * 60 * 1000,
};

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Issues a single-use token, storing only its hash. Any older token of the
 *  same type for that user is invalidated so only the newest link works. */
export async function issueToken(userId: string, type: TokenType) {
  await prisma.token.deleteMany({ where: { userId, type, usedAt: null } });
  const token = randomBytes(32).toString("base64url");
  await prisma.token.create({
    data: {
      userId,
      type,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + TTL_MS[type]),
    },
  });
  return token;
}

export async function consumeToken(token: string, type: TokenType) {
  if (!token) return null;
  const record = await prisma.token.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!record || record.type !== type) return null;
  if (record.usedAt) return null;
  if (record.expiresAt.getTime() < Date.now()) return null;

  // Constant-time compare guards against a hypothetical timing oracle on the
  // hash lookup; the DB lookup above is the real check.
  const a = Buffer.from(record.tokenHash);
  const b = Buffer.from(hashToken(token));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  await prisma.token.update({ where: { id: record.id }, data: { usedAt: new Date() } });
  return record.user;
}
