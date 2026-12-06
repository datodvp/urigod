"use client";

import { useTranslations } from "next-intl";
import type { DomainStatus, ShopStatus } from "@/lib/admin-contract";

const base = "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium";

export function ShopStatusBadge({ status }: { status: ShopStatus }) {
  const t = useTranslations("admin.status");
  return (
    <span
      className={`${base} ${
        status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-neutral-200 text-neutral-700"
      }`}
    >
      {t(status)}
    </span>
  );
}

const DOMAIN_STYLES: Record<DomainStatus, string> = {
  pending: "bg-amber-100 text-amber-900",
  verified: "bg-emerald-100 text-emerald-800",
  misconfigured: "bg-red-100 text-red-800",
};

export function DomainStatusBadge({ status }: { status: DomainStatus }) {
  const t = useTranslations("admin.domainStatus");
  return <span className={`${base} ${DOMAIN_STYLES[status]}`}>{t(status)}</span>;
}

export function PendingInviteBadge() {
  const t = useTranslations("admin.owners");
  return <span className={`${base} bg-amber-100 text-amber-900`}>{t("invitedPending")}</span>;
}
