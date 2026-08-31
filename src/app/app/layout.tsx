import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@/components/app-shell";
import { Providers } from "@/components/providers";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  const dueCount = await prisma.flashcard.count({
    where: { userId: user.id, state: { dueAt: { lte: new Date() } } },
  });

  return (
    <Providers>
      <AppShell
        user={{ name: user.name, email: user.email, streakCount: user.streakCount }}
        dueCount={dueCount}
      >
        {children}
      </AppShell>
    </Providers>
  );
}
