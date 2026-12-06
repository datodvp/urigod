"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ServiceItem, StaffListItem } from "@/lib/dashboard-contract";
import { useDashboardFormat } from "./format";
import { Avatar, EmptyState, InactiveBadge, PageHeader, PlusIcon } from "./ui";

const addLink =
  "flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-neutral-900 px-4 text-sm font-semibold text-white active:bg-neutral-700";

const rowLink =
  "flex min-h-16 items-center gap-3 rounded-xl border border-neutral-200 p-3 active:bg-neutral-50 hover:border-neutral-400";

const chevron = (
  <svg
    viewBox="0 0 24 24"
    className="size-5 shrink-0 text-neutral-400"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden
  >
    <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Services list (inactive ones greyed). */
export function ServiceList({ services }: { services: ServiceItem[] }) {
  const t = useTranslations("dashboard.services");
  const f = useDashboardFormat();
  return (
    <>
      <PageHeader
        title={t("title")}
        action={
          <Link href="/services/new" className={addLink}>
            <PlusIcon />
            {t("add")}
          </Link>
        }
      />
      {services.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <ul className="flex max-w-2xl flex-col gap-2">
          {services.map((s) => (
            <li key={s.id}>
              <Link
                href={`/services/${s.id}`}
                className={`${rowLink} ${s.active ? "" : "opacity-60"}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium">{s.name}</span>
                    {!s.active && <InactiveBadge />}
                  </span>
                  <span className="block text-sm text-neutral-600">
                    {f.duration(s.durationMin)} · {f.price(s.priceGel)}
                  </span>
                </span>
                {chevron}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 max-w-2xl text-sm text-neutral-600">{t("noDeleteHint")}</p>
    </>
  );
}

/** Staff list (inactive ones greyed). */
export function StaffList({ staff }: { staff: StaffListItem[] }) {
  const t = useTranslations("dashboard.staff");
  return (
    <>
      <PageHeader
        title={t("title")}
        action={
          <Link href="/staff/new" className={addLink}>
            <PlusIcon />
            {t("add")}
          </Link>
        }
      />
      {staff.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <ul className="flex max-w-2xl flex-col gap-2">
          {staff.map((s) => (
            <li key={s.id}>
              <Link
                href={`/staff/${s.id}`}
                className={`${rowLink} ${s.active ? "" : "opacity-60"}`}
              >
                <Avatar name={s.name} photoUrl={s.photoUrl} />
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate font-medium">{s.name}</span>
                  {!s.active && <InactiveBadge />}
                </span>
                {chevron}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 max-w-2xl text-sm text-neutral-600">{t("noDeleteHint")}</p>
    </>
  );
}
