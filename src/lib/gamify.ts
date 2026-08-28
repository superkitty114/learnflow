import { prisma } from "./prisma";

/** Day key in the user's own timezone, so a late-night session still counts
 *  toward the right day. */
export function dayKey(timezone = "UTC", date = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC" }).format(date);
  }
}

function previousDay(key: string) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const XP = {
  note_created: 20,
  note_enhanced: 15,
  transcript_ready: 25,
  quiz_completed: 40,
  cards_reviewed: 2, // per card
  video_rendered: 60,
  document_imported: 15,
  task_completed: 10,
} as const;

export type ActivityType = keyof typeof XP;

/**
 * Records an activity, awards XP and advances the daily streak. Returns the
 * updated totals so the UI can celebrate immediately.
 */
export async function recordActivity(
  userId: string,
  type: ActivityType,
  options: { minutes?: number; xp?: number; meta?: Record<string, unknown> } = {},
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true, streakCount: true, streakLastDay: true, xp: true, studyMinutes: true },
  });
  if (!user) return null;

  const today = dayKey(user.timezone);
  const xp = options.xp ?? XP[type] ?? 5;
  const minutes = options.minutes ?? 0;

  let streak = user.streakCount;
  if (user.streakLastDay !== today) {
    streak = user.streakLastDay === previousDay(today) ? user.streakCount + 1 : 1;
  }

  const [, updated] = await prisma.$transaction([
    prisma.activityLog.create({
      data: { userId, type, minutes, xp, meta: JSON.stringify(options.meta ?? {}) },
    }),
    prisma.user.update({
      where: { id: userId },
      data: {
        xp: { increment: xp },
        studyMinutes: { increment: minutes },
        streakCount: streak,
        streakLastDay: today,
      },
      select: { xp: true, streakCount: true, studyMinutes: true },
    }),
  ]);

  return updated;
}

export function levelFromXp(xp: number) {
  // Gentle curve: level N needs 100 * N^1.4 cumulative XP.
  let level = 1;
  while (xp >= Math.round(100 * Math.pow(level, 1.4))) level += 1;
  const floor = level === 1 ? 0 : Math.round(100 * Math.pow(level - 1, 1.4));
  const ceiling = Math.round(100 * Math.pow(level, 1.4));
  return {
    level,
    into: xp - floor,
    needed: ceiling - floor,
    progress: Math.min(1, (xp - floor) / Math.max(1, ceiling - floor)),
  };
}
