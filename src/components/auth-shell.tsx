import Link from "next/link";

/** Shared frame for every signed-out page. */
export function AuthShell({
  eyebrow,
  title,
  intro,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  intro?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-14">
      <Link href="/" className="mb-10 flex items-baseline gap-2.5">
        <span className="font-display text-[20px] font-semibold">LearnFlow</span>
        <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
      </Link>

      <div className="rise">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-3 text-[2rem] leading-tight">{title}</h1>
        {intro && <p className="mt-3 text-[15px] leading-relaxed text-soft">{intro}</p>}
        <div className="mt-7">{children}</div>
      </div>

      {footer && <div className="mt-8 border-t border-rule pt-5 text-sm text-soft">{footer}</div>}
    </main>
  );
}
