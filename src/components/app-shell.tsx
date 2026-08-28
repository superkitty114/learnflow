"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { signOut } from "next-auth/react";
import { ThemeToggle, Spinner } from "./ui";

type NavItem = { href: string; label: string; glyph: string; exact?: boolean };

const PRIMARY: NavItem[] = [
  { href: "/app", label: "Desk", glyph: "◈", exact: true },
  { href: "/app/notes", label: "Notes", glyph: "✎" },
  { href: "/app/courses", label: "Courses", glyph: "▤" },
];

const CAPTURE: NavItem[] = [
  { href: "/app/record", label: "Record", glyph: "●" },
  { href: "/app/upload", label: "Upload", glyph: "↑" },
];

const STUDY: NavItem[] = [
  { href: "/app/study", label: "Review", glyph: "⟳" },
  { href: "/app/tutor", label: "Tutor", glyph: "✦" },
  { href: "/app/plan", label: "Plan", glyph: "▦" },
];

export function AppShell({
  user,
  dueCount,
  children,
}: {
  user: { name: string | null; email: string; streakCount: number };
  dueCount: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setNavOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  const link = (item: NavItem, badge?: number) => {
    const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        className="group flex items-center gap-2.5 rounded-[3px] px-2.5 py-1.5 text-[14px] transition-colors"
        style={{
          background: active ? "var(--sunken)" : undefined,
          color: active ? "var(--ink)" : "var(--ink-soft)",
          fontWeight: active ? 600 : 400,
        }}
      >
        <span
          className="w-3.5 text-center text-[11px]"
          style={{ color: active ? "var(--accent)" : "var(--ink-faint)" }}
          aria-hidden
        >
          {item.glyph}
        </span>
        <span className="flex-1">{item.label}</span>
        {badge ? (
          <span className="font-mono text-[10px] text-accent">{badge > 99 ? "99+" : badge}</span>
        ) : null}
      </Link>
    );
  };

  const section = (label: string, items: NavItem[], badges?: Record<string, number>) => (
    <div className="space-y-0.5">
      <div className="eyebrow px-2.5 pb-1.5 pt-4">{label}</div>
      {items.map((item) => link(item, badges?.[item.href]))}
    </div>
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[228px_1fr]">
      {/* Rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[228px] overflow-y-auto border-r border-rule bg-paper px-3.5 pb-6 transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0 ${
          navOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Link href="/app" className="flex items-baseline gap-2 px-2.5 pb-1 pt-5">
          <span className="font-display text-[19px] font-semibold">LearnFlow</span>
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
        </Link>

        <div className="mt-4 space-y-0.5">{PRIMARY.map((item) => link(item))}</div>
        {section("Capture", CAPTURE)}
        {section("Study", STUDY, { "/app/study": dueCount })}

        <div className="mt-6 border-t border-rule pt-4">
          <div className="flex items-center gap-2 px-2.5">
            <span className="text-[13px]" aria-hidden>
              🔥
            </span>
            <span className="font-mono text-[11px] text-soft">
              {user.streakCount} day{user.streakCount === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      </aside>

      {navOpen && (
        <div
          className="fixed inset-0 z-30 bg-[rgba(20,17,12,0.4)] md:hidden"
          onClick={() => setNavOpen(false)}
        />
      )}

      {/* Content column */}
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-rule bg-paper/95 px-4 py-2.5 backdrop-blur md:px-8">
          <button
            className="btn btn-quiet md:hidden"
            onClick={() => setNavOpen((v) => !v)}
            aria-label="Menu"
          >
            ☰
          </button>

          <GlobalSearch />

          <ThemeToggle />

          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-rule bg-sunken font-display text-[13px] font-semibold"
              aria-label="Account menu"
            >
              {(user.name ?? user.email)[0]?.toUpperCase()}
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="card absolute right-0 z-20 mt-2 w-56 py-1.5">
                  <div className="border-b border-rule px-3.5 pb-2 pt-1">
                    <div className="truncate text-[13.5px] font-semibold">{user.name ?? "Your account"}</div>
                    <div className="truncate text-xs text-faint">{user.email}</div>
                  </div>
                  <Link href="/app/settings" className="block px-3.5 py-2 text-[13.5px] hover:bg-sunken">
                    Settings
                  </Link>
                  <button
                    onClick={() => signOut({ callbackUrl: "/" })}
                    className="block w-full px-3.5 py-2 text-left text-[13.5px] hover:bg-sunken"
                  >
                    Sign out
                  </button>
                </div>
              </>
            )}
          </div>
        </header>

        <main className="px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  );
}

function GlobalSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Cmd/Ctrl-K focuses search from anywhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    setBusy(true);
    const timer = setTimeout(async () => {
      const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      if (response.ok) setResults((await response.json()).results ?? []);
      setBusy(false);
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="relative flex-1">
      <input
        ref={input}
        className="field py-1.5 pl-8 text-[13.5px]"
        placeholder="Search your notes…   ⌘K"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 160)}
      />
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-faint" aria-hidden>
        ⌕
      </span>
      {busy && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-faint">
          <Spinner />
        </span>
      )}

      {open && results.length > 0 && (
        <div className="card absolute left-0 right-0 z-30 mt-1.5 max-h-[60vh] overflow-y-auto py-1">
          {results.map((result) => (
            <button
              key={result.noteId}
              onMouseDown={() => router.push(`/app/notes/${result.noteId}`)}
              className="block w-full px-3.5 py-2.5 text-left hover:bg-sunken"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13.5px] font-semibold">{result.title}</span>
                {result.course && <span className="chip shrink-0">{result.course}</span>}
              </div>
              <div className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-faint">{result.quote}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
