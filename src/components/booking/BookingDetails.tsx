"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

/** Definition list of booking facts (confirm, done and cancel screens). */
export function BookingDetails({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 px-4">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-4 py-3">
          <dt className="shrink-0 text-sm text-neutral-600">{r.label}</dt>
          <dd className="min-w-0 text-right font-medium break-words">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MapsLink({ address }: { address: string }) {
  const t = useTranslations("shop");
  return (
    <a
      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
      target="_blank"
      rel="noopener noreferrer"
      title={t("openInMaps")}
      className="underline underline-offset-2"
    >
      {address}
    </a>
  );
}
