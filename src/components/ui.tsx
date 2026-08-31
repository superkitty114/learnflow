"use client";

import { useEffect, useRef, useState } from "react";

/* --------------------------------------------------------------------------
   Small shared pieces. Everything here is presentational; anything that talks
   to the API lives in its own component file.
   -------------------------------------------------------------------------- */

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Notice({
  tone = "info",
  children,
  onDismiss,
}: {
  tone?: "info" | "error" | "success";
  children: React.ReactNode;
  onDismiss?: () => void;
}) {
  const styles: Record<string, string> = {
    info: "border-l-teal bg-[color-mix(in_srgb,var(--teal)_8%,transparent)]",
    error: "border-l-accent bg-accent-soft",
    success: "border-l-teal bg-[color-mix(in_srgb,var(--teal)_10%,transparent)]",
  };
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`flex items-start gap-3 border border-rule border-l-2 px-4 py-3 text-[14px] leading-relaxed ${styles[tone]}`}
    >
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <button onClick={onDismiss} className="btn-quiet -my-1 -mr-2 text-lg leading-none" aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <div className="text-4xl opacity-25" aria-hidden>
        ✎
      </div>
      <h3 className="text-lg">{title}</h3>
      <p className="max-w-sm text-sm text-soft">{body}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="eyebrow">{label}</div>
      <div className="mt-1 font-display text-[26px] leading-none">{value}</div>
      {hint && <div className="mt-1.5 text-xs text-faint">{hint}</div>}
    </div>
  );
}

export function ProgressBar({ value, tone = "accent" }: { value: number; tone?: "accent" | "teal" }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken">
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${Math.max(0, Math.min(100, value))}%`,
          background: tone === "accent" ? "var(--accent)" : "var(--teal)",
        }}
      />
    </div>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<"day" | "night">("day");

  useEffect(() => {
    const current = (document.documentElement.getAttribute("data-theme") as "day" | "night") ?? "day";
    setTheme(current);
  }, []);

  const flip = () => {
    const next = theme === "day" ? "night" : "day";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("lf-theme", next);
    } catch {
      // Private browsing - the choice just won't persist.
    }
  };

  return (
    <button onClick={flip} className="btn btn-quiet" title="Switch theme" aria-label="Switch theme">
      {theme === "day" ? "◐" : "◑"}
    </button>
  );
}

/** Confirm-before-destroy that doesn't rely on window.confirm. */
export function DangerButton({
  onConfirm,
  label,
  confirmLabel = "Really delete?",
  className = "btn btn-quiet",
}: {
  onConfirm: () => void;
  label: string;
  confirmLabel?: string;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <button
      className={className}
      style={armed ? { color: "var(--accent)" } : undefined}
      onClick={() => {
        if (armed) {
          onConfirm();
          setArmed(false);
          return;
        }
        setArmed(true);
        timer.current = setTimeout(() => setArmed(false), 4000);
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(20,17,12,0.5)] px-4 py-10 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`card rise w-full ${width}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <h2 className="font-display text-lg">{title}</h2>
          <button onClick={onClose} className="btn-quiet text-xl leading-none" aria-label="Close">
            ×
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string; badge?: number | string }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-rule" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className="relative whitespace-nowrap px-3.5 py-2.5 text-[13.5px] font-semibold transition-colors"
          style={{
            color: active === tab.id ? "var(--ink)" : "var(--ink-faint)",
            boxShadow: active === tab.id ? "inset 0 -2px 0 var(--accent)" : undefined,
          }}
        >
          {tab.label}
          {tab.badge !== undefined && tab.badge !== 0 && (
            <span className="ml-1.5 font-mono text-[10px] text-faint">{tab.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}
