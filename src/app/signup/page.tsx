import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/session";
import { integrations } from "@/lib/env";
import { AuthShell } from "@/components/auth-shell";
import { SignupForm } from "./signup-form";

export const metadata = { title: "Create your account" };

export default async function SignupPage() {
  if (await currentUser()) redirect("/app");
  const setup = integrations();

  return (
    <AuthShell
      eyebrow="Get started"
      title="Create your account"
      intro="One workspace for every lecture, every reading and every exam."
      footer={
        <>
          Already have one?{" "}
          <Link href="/login" className="link-underline font-semibold text-ink">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm google={setup.google} apple={setup.apple} />
    </AuthShell>
  );
}
