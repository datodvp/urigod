"use client";

import { useTranslations } from "next-intl";
import type { AdminShopDetail } from "@/lib/admin-contract";
import { useBookingFormat } from "../booking/format";
import { PageHeader } from "../dashboard/ui";
import { ShopStatusControl } from "./ShopStatusControl";
import { ShopStatusBadge } from "./badges";

/** Shop detail header: name, status + toggle, site links, booking counts. */
export function ShopHeader({ shop, slugUrl }: { shop: AdminShopDetail; slugUrl: string }) {
  const t = useTranslations("admin.detail");
  const f = useBookingFormat();
  const display = (url: string) => url.replace(/^https?:\/\//, "");

  return (
    <div className="flex flex-col gap-3">
      <PageHeader title={shop.name} backHref="/" />
      <div className="flex flex-col gap-3 rounded-2xl border border-neutral-200 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-neutral-600">{t("status")}:</span>
          <ShopStatusBadge status={shop.status} />
          <span className="ml-auto">
            <ShopStatusControl shopId={shop.id} status={shop.status} />
          </span>
        </div>
        {shop.status === "inactive" && (
          <p className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-700">
            {t("inactiveNote")}
          </p>
        )}
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-neutral-600">{t("bookingSite")}</dt>
          <dd className="min-w-0">
            <a
              href={shop.siteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center font-medium break-all text-sky-800 underline-offset-2 hover:underline sm:min-h-0"
            >
              {display(shop.siteUrl)} ↗
            </a>
          </dd>
          {slugUrl !== shop.siteUrl && (
            <>
              <dt className="text-neutral-600">{t("slugUrl")}</dt>
              <dd className="min-w-0">
                <a
                  href={slugUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center break-all text-sky-800 underline-offset-2 hover:underline sm:min-h-0"
                >
                  {display(slugUrl)} ↗
                </a>
              </dd>
            </>
          )}
          <dt className="text-neutral-600">{t("slug")}</dt>
          <dd className="font-mono">{shop.slug}</dd>
          <dt className="text-neutral-600">{t("created")}</dt>
          <dd>{f.instantDate(shop.createdAt)}</dd>
          <dt className="text-neutral-600">{t("bookings")}</dt>
          <dd>
            {t("bookingsCounts", {
              total: shop.bookings.total,
              last30: shop.bookings.last30Days,
              upcoming: shop.bookings.upcoming,
            })}
          </dd>
        </dl>
      </div>
    </div>
  );
}
