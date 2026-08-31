import NextAuth, { type DefaultSession } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import Apple from "next-auth/providers/apple";
import { CredentialsSignin } from "@auth/core/errors";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { env } from "./env";

declare module "next-auth" {
  interface Session {
    user: { id: string; plan: string; emailVerified: Date | null } & DefaultSession["user"];
  }
}

/** Distinguishes "your email isn't confirmed yet" from "wrong password" so the
 *  sign-in page can offer to resend the confirmation link. */
export class EmailNotVerified extends CredentialsSignin {
  code = "email_not_verified";
}
export class InvalidCredentials extends CredentialsSignin {
  code = "invalid_credentials";
}

const providers = [
  Credentials({
    id: "credentials",
    name: "Email and password",
    credentials: { email: {}, password: {} },
    async authorize(raw) {
      const email = String(raw?.email ?? "").trim().toLowerCase();
      const password = String(raw?.password ?? "");
      if (!email || !password) throw new InvalidCredentials();

      const user = await prisma.user.findUnique({ where: { email } });
      // Compare against a dummy hash when the account is missing or is
      // OAuth-only, so response time does not reveal whether the email exists.
      const hash = user?.passwordHash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidiu";
      const ok = await bcrypt.compare(password, hash);
      if (!user || !user.passwordHash || !ok) throw new InvalidCredentials();
      if (!user.emailVerified) throw new EmailNotVerified();

      return { id: user.id, email: user.email, name: user.name, image: user.image };
    },
  }),
];

if (env.google.id && env.google.secret) {
  providers.push(
    // Google verifies email ownership, so linking to an existing account with
    // the same address is safe and avoids duplicate accounts.
    Google({
      clientId: env.google.id,
      clientSecret: env.google.secret,
      allowDangerousEmailAccountLinking: true,
    }) as any,
  );
}

if (env.apple.id && env.apple.secret) {
  providers.push(
    Apple({
      clientId: env.apple.id,
      clientSecret: env.apple.secret,
      allowDangerousEmailAccountLinking: true,
    }) as any,
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  trustHost: true,
  pages: { signIn: "/login", error: "/login", verifyRequest: "/verify-email" },
  providers,
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user?.id) token.uid = user.id;
      if (token.uid && (trigger === "signIn" || trigger === "update" || !token.plan)) {
        const db = await prisma.user.findUnique({
          where: { id: token.uid as string },
          select: { plan: true, emailVerified: true, name: true, image: true },
        });
        token.plan = db?.plan ?? "free";
        token.verified = db?.emailVerified ? db.emailVerified.toISOString() : null;
        token.name = db?.name ?? token.name;
        token.picture = db?.image ?? token.picture;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid) session.user.id = token.uid as string;
      session.user.plan = (token.plan as string) ?? "free";
      session.user.emailVerified = token.verified ? new Date(token.verified as string) : null;
      return session;
    },
  },
  events: {
    // An OAuth provider has already proven the address, so mark it confirmed.
    async linkAccount({ user }) {
      if (user.id) {
        await prisma.user.update({
          where: { id: user.id },
          data: { emailVerified: new Date() },
        });
      }
    },
  },
});
