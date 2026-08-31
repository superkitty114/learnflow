import { redirect } from "next/navigation";
import { auth } from "./auth";
import { prisma } from "./prisma";

export type CurrentUser = {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  plan: string;
  xp: number;
  streakCount: number;
  streakLastDay: string | null;
};

/** Server-component / route-handler helper. Returns null when signed out. */
export async function currentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      plan: true,
      xp: true,
      streakCount: true,
      streakLastDay: true,
      emailVerified: true,
    },
  });
  if (!user || !user.emailVerified) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    plan: user.plan,
    xp: user.xp,
    streakCount: user.streakCount,
    streakLastDay: user.streakLastDay,
  };
}

/** Use in pages: redirects to sign-in when there is no confirmed session. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
