"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Spinner } from "@/components/booking/ui";
import { useErrorText } from "./useAction";

export {
  Alert,
  Avatar,
  EmptyState,
  Spinner,
  inputClass,
  primaryButton,
  secondaryButton,
} from "@/components/booking/ui";

/** Button that shrinks to its content on wide screens (forms keep full width on phones). */
export const saveButton =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-neutral-900 px-6 text-base font-semibold text-white active:bg-neutral-700 disabled:opacity-60 sm:w-auto";

export const smallButton =
  "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg border border-neutral-300 px-3 text-sm font-medium text-neutral-800 active:bg-neutral-100 disabled:opacity-60";

export const dangerButton =
  "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-300 px-4 text-base font-medium text-red-700 active:bg-red-50 disabled:opacity-60";

export const selectClass =
  "block min-h-12 w-full rounded-xl border border-neutral-300 bg-white px-3 text-base outline-none focus:border-neutral-900 focus:ring-1 focus:ring-neutral-900";

/** Page heading with an optional back link and an optional action on the right. */
export function PageHeader({
  title,
  backHref,
  action,
}: {
  title: string;
  backHref?: string;
  action?: ReactNode;
}) {
  const t = useTranslations("dashboard.common");
  return (
    <div className="mb-4 flex items-center gap-2">
      {backHref && (
        <Link
          href={backHref}
          aria-label={t("back")}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full active:bg-neutral-100"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{title}</h1>
      {action}
    </div>
  );
}

/** A card-like group of related fields with its own save button. */
export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-neutral-200 p-4">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-neutral-600">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-neutral-800">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-sm text-neutral-600">{hint}</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** Checkbox styled as a switch; the whole row is the tap target. */
export function Switch({
  id,
  checked,
  onChange,
  label,
  description,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label htmlFor={id} className="flex min-h-12 cursor-pointer items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-neutral-800">{label}</span>
        {description && <span className="block text-sm text-neutral-600">{description}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className="relative h-7 w-12 shrink-0 rounded-full bg-neutral-300 transition-colors peer-checked:bg-neutral-900 peer-focus-visible:ring-2 peer-focus-visible:ring-neutral-900 peer-focus-visible:ring-offset-2 after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5"
      />
    </label>
  );
}

/** Save button + result line (error or "saved") at the bottom of a form. */
export function FormFooter({
  pending,
  error,
  success,
  label,
  successText,
  errorOverride,
}: {
  /** Contextual texts for some error codes (falls back to dashboard.errors). */
  errorOverride?: Partial<Record<string, string>>;
  pending: boolean;
  error: string | null;
  success: boolean;
  label?: string;
  successText?: string;
}) {
  const t = useTranslations("dashboard.common");
  const errorText = useErrorText();
  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {errorOverride?.[error] ?? errorText(error)}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <button type="submit" disabled={pending} className={saveButton}>
          {pending && <Spinner />}
          {pending ? t("saving") : (label ?? t("save"))}
        </button>
        <p role="status" aria-live="polite" className="text-sm font-medium text-emerald-700">
          {success && !pending ? (successText ?? t("saved")) : ""}
        </p>
      </div>
    </div>
  );
}

export function InactiveBadge() {
  const t = useTranslations("dashboard.common");
  return (
    <span className="shrink-0 rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-700">
      {t("inactive")}
    </span>
  );
}

export function PlusIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      aria-hidden
    >
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}
