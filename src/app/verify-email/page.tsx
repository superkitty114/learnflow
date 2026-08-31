import { AuthShell } from "@/components/auth-shell";
import { VerifyPanel } from "./verify-panel";

export const metadata = { title: "Confirm your email" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  return (
    <AuthShell
      eyebrow="One more step"
      title={token ? "Confirming your email" : "Confirm your email"}
      intro={
        token
          ? undefined
          : "We sent a confirmation link to your inbox. Open it to finish setting up your account."
      }
    >
      <VerifyPanel token={token ?? null} />
    </AuthShell>
  );
}
