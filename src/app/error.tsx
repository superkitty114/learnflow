"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[learnflow]", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 text-center">
      <p className="eyebrow">Something broke</p>
      <h1 className="mt-3 text-[2rem]">That didn't work</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-soft">
        Your notes are safe. Try again, and if it keeps happening the server log will have the
        details.
      </p>
      {error.digest && (
        <p className="mt-3 font-mono text-[11px] text-faint">reference {error.digest}</p>
      )}
      <div className="mt-7 flex justify-center gap-2">
        <button onClick={reset} className="btn btn-primary">
          Try again
        </button>
        <Link href="/app" className="btn btn-ghost">
          Back to your desk
        </Link>
      </div>
    </main>
  );
}
