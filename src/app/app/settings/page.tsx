import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { integrations } from "@/lib/env";
import { levelFromXp } from "@/lib/gamify";
import { SettingsPanel } from "./panel";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();

  const [counts, accounts, storage] = await Promise.all([
    Promise.all([
      prisma.note.count({ where: { userId: user.id } }),
      prisma.flashcard.count({ where: { userId: user.id } }),
      prisma.quizAttempt.count({ where: { userId: user.id, submittedAt: { not: null } } }),
      prisma.videoProject.count({ where: { userId: user.id } }),
    ]),
    prisma.account.findMany({ where: { userId: user.id }, select: { provider: true } }),
    prisma.source.aggregate({ where: { userId: user.id }, _sum: { sizeBytes: true }, _count: true }),
  ]);

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { timezone: true, studyMinutes: true, createdAt: true, passwordHash: true },
  });

  return (
    <SettingsPanel
      user={{
        name: user.name ?? "",
        email: user.email,
        timezone: dbUser?.timezone ?? "UTC",
        plan: user.plan,
        xp: user.xp,
        level: levelFromXp(user.xp),
        streak: user.streakCount,
        studyMinutes: dbUser?.studyMinutes ?? 0,
        memberSince: dbUser?.createdAt.toISOString() ?? new Date().toISOString(),
        hasPassword: Boolean(dbUser?.passwordHash),
        providers: accounts.map((a) => a.provider),
      }}
      stats={{
        notes: counts[0],
        cards: counts[1],
        attempts: counts[2],
        videos: counts[3],
        files: storage._count,
        bytes: storage._sum.sizeBytes ?? 0,
      }}
      setup={integrations()}
    />
  );
}
