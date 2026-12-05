"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";

/** Heading of a flow step; takes focus when the step appears (after user interaction). */
export function StepHeading({ children, focus }: { children: ReactNode; focus: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return (
    <h2 ref={ref} tabIndex={-1} className="text-lg font-semibold outline-none">
      {children}
    </h2>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
    />
  );
}

export function LoadingRows({ rows = 3 }: { rows?: number }) {
  const t = useTranslations("booking");
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <span className="sr-only">{t("loading")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-xl bg-neutral-100" />
      ))}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("booking");
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    >
      <p>{t("loadError")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 min-h-11 rounded-lg bg-red-700 px-4 font-medium text-white active:bg-red-800"
      >
        {t("retry")}
      </button>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-600">
      {children}
    </p>
  );
}

export function Alert({
  children,
  tone = "error",
}: {
  children: ReactNode;
  tone?: "error" | "info";
}) {
  const styles =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-800"
      : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <p role="alert" className={`rounded-xl border p-3 text-sm ${styles}`}>
      {children}
    </p>
  );
}

export function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    return (
      // Staff photos are small pre-resized images from Storage; no paid optimisation.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photoUrl}
        alt=""
        width={44}
        height={44}
        className="size-11 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-base font-semibold text-neutral-700"
    >
      {name.charAt(0)}
    </span>
  );
}

export const primaryButton =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-4 text-base font-semibold text-white active:bg-neutral-700 disabled:opacity-60";

export const secondaryButton =
  "flex min-h-11 w-full items-center justify-center rounded-xl border border-neutral-300 px-4 text-base font-medium text-neutral-800 active:bg-neutral-100 disabled:opacity-60";

export const optionButton =
  "flex min-h-16 w-full items-center gap-3 rounded-xl border border-neutral-200 p-3 text-left active:bg-neutral-50 disabled:opacity-60 aria-pressed:border-neutral-900 aria-pressed:ring-1 aria-pressed:ring-neutral-900";

export const inputClass =
  "block min-h-12 w-full rounded-xl border border-neutral-300 px-3 text-base outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900";
