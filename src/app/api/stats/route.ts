import { prisma } from "@/lib/prisma";
import { route } from "@/lib/api";
import { dayKey, levelFromXp } from "@/lib/gamify";

/** Everything the dashboard needs in one round trip. */
export const GET = route(async ({ session }) => {
  const userId = session.userId;
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [user, notes, dueCards, newCards, attempts, activity, weakest, openTasks] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { xp: true, streakCount: true, studyMinutes: true, timezone: true, streakLastDay: true },
    }),
    prisma.note.count({ where: { userId, archived: false } }),
    prisma.flashcard.count({ where: { userId, state: { dueAt: { lte: now } } } }),
    prisma.flashcard.count({ where: { userId, state: { is: null } } }),
    prisma.quizAttempt.findMany({
      where: { userId, submittedAt: { not: null } },
      orderBy: { submittedAt: "desc" },
      take: 10,
      select: {
        id: true,
        score: true,
        maxScore: true,
        submittedAt: true,
        quiz: { select: { id: true, title: true } },
      },
    }),
    prisma.activityLog.findMany({
      where: { userId, createdAt: { gte: weekAgo } },
      select: { createdAt: true, minutes: true, xp: true, type: true },
    }),
    prisma.topicMastery.findMany({
      where: { userId, attempts: { gte: 2 } },
      orderBy: { mastery: "asc" },
      take: 6,
      select: { topic: true, mastery: true, attempts: true, noteId: true },
    }),
    prisma.studyTask.findMany({
      where: { userId, done: false },
      orderBy: [{ day: "asc" }],
      take: 6,
      include: { plan: { select: { title: true, examDate: true } } },
    }),
  ]);

  const timezone = user?.timezone ?? "UTC";
  const byDay = new Map<string, { minutes: number; xp: number }>();
  for (let i = 6; i >= 0; i -= 1) {
    byDay.set(dayKey(timezone, new Date(now.getTime() - i * 24 * 60 * 60 * 1000)), { minutes: 0, xp: 0 });
  }
  for (const entry of activity) {
    const key = dayKey(timezone, entry.createdAt);
    const bucket = byDay.get(key);
    if (bucket) {
      bucket.minutes += entry.minutes;
      bucket.xp += entry.xp;
    }
  }

  const averagePercent = attempts.length
    ? Math.round(
        (attempts.reduce((sum, a) => sum + (a.maxScore ? a.score / a.maxScore : 0), 0) / attempts.length) * 100,
      )
    : null;

  return {
    xp: user?.xp ?? 0,
    level: levelFromXp(user?.xp ?? 0),
    streak: user?.streakCount ?? 0,
    studyMinutes: user?.studyMinutes ?? 0,
    notes,
    cards: { due: dueCards, new: newCards },
    averagePercent,
    recentAttempts: attempts,
    week: [...byDay.entries()].map(([day, value]) => ({ day, ...value })),
    weakest,
    openTasks,
  };
});
