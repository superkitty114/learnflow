import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-3 text-[2.2rem]">That page isn't here</h1>
      <p className="mt-3 text-[15px] text-soft">
        The link may be stale, or the note may have been deleted.
      </p>
      <div className="mt-7 flex justify-center gap-2">
        <Link href="/app" className="btn btn-primary">
          Back to your desk
        </Link>
        <Link href="/app/notes" className="btn btn-ghost">
          Your notes
        </Link>
      </div>
    </main>
  );
}
