import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/session";
import { integrations } from "@/lib/env";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/app");
  const setup = integrations();

  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in to LearnFlow"
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="link-underline font-semibold text-ink">
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm google={setup.google} apple={setup.apple} />
    </AuthShell>
  );
}
