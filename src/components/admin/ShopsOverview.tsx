"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import type { AdminShopRow, ShopStatus } from "@/lib/admin-contract";
import { EmptyState, inputClass } from "../dashboard/ui";
import { DomainStatusBadge, ShopStatusBadge } from "./badges";

type Filter = ShopStatus | "all";

/** "http://demo.localhost:3000" → "demo.localhost:3000". */
function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

function matches(shop: AdminShopRow, filter: Filter, query: string): boolean {
  if (filter !== "all" && shop.status !== filter) return false;
  if (!query) return true;
  return (
    shop.name.toLocaleLowerCase().includes(query) ||
    shop.slug.includes(query) ||
    (shop.customDomain ?? "").includes(query)
  );
}

/**
 * Shop list of the admin "/" page: filter (all / active / inactive, with
 * counts) and search by name, slug or domain, both client-side. Cards on
 * phones, a table from lg.
 */
export function ShopsOverview({ shops }: { shops: AdminShopRow[] }) {
  const t = useTranslations("admin.shops");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(
    () => ({
      all: shops.length,
      active: shops.filter((s) => s.status === "active").length,
      inactive: shops.filter((s) => s.status === "inactive").length,
    }),
    [shops],
  );
  const q = query.trim().toLocaleLowerCase();
  const visible = shops.filter((s) => matches(s, filter, q));

  if (shops.length === 0) {
    return <EmptyState>{t("emptyAll")}</EmptyState>;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div
          role="group"
          aria-label={t("filterLabel")}
          className="flex gap-1 rounded-xl bg-neutral-100 p-1"
        >
          {(["all", "active", "inactive"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className="min-h-10 flex-1 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-neutral-700 aria-pressed:bg-white aria-pressed:text-neutral-900 aria-pressed:shadow-sm sm:flex-none"
            >
              {t(`filter.${f}`)} <span className="text-neutral-500">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="sm:ml-auto sm:w-72">
          <label htmlFor="shop-search" className="sr-only">
            {t("search")}
          </label>
          <input
            id="shop-search"
            type="search"
            placeholder={t("searchPlaceholder")}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState>{t("emptyFiltered")}</EmptyState>
      ) : (
        <>
          {/* Cards (phones, tablets) */}
          <ul className="flex flex-col gap-3 lg:hidden">
            {visible.map((shop) => (
              <li key={shop.id} className="rounded-2xl border border-neutral-200">
                <Link
                  href={`/shops/${shop.id}`}
                  className="flex flex-col gap-1 rounded-t-2xl p-4 pb-2 active:bg-neutral-50"
                >
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-semibold">{shop.name}</span>
                    <ShopStatusBadge status={shop.status} />
                  </span>
                  <span className="text-sm text-neutral-600">{shop.slug}</span>
                  {shop.customDomain && shop.domainStatus && (
                    <span className="flex items-center gap-2 text-sm text-neutral-700">
                      <span className="min-w-0 truncate">{shop.customDomain}</span>
                      <DomainStatusBadge status={shop.domainStatus} />
                    </span>
                  )}
                  <span className="truncate text-sm text-neutral-600">
                    {shop.ownerEmails.length > 0 ? shop.ownerEmails.join(", ") : t("noOwners")}
                  </span>
                  <span className="text-sm text-neutral-700">
                    {t("bookingsLine", {
                      total: shop.bookings.total,
                      last30: shop.bookings.last30Days,
                      upcoming: shop.bookings.upcoming,
                    })}
                  </span>
                </Link>
                <a
                  href={shop.siteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center truncate border-t border-neutral-100 px-4 text-sm font-medium text-sky-800"
                >
                  {displayUrl(shop.siteUrl)} ↗
                </a>
              </li>
            ))}
          </ul>

          {/* Table (laptops) */}
          <div className="hidden overflow-x-auto rounded-2xl border border-neutral-200 lg:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-600 uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t("colShop")}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t("colSite")}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t("colDomain")}
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    {t("colOwners")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t("colTotal")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t("col30")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    {t("colUpcoming")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {visible.map((shop) => (
                  <tr key={shop.id} className="align-top hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <Link
                        href={`/shops/${shop.id}`}
                        className="font-semibold text-neutral-900 underline-offset-2 hover:underline"
                      >
                        {shop.name}
                      </Link>
                      <div className="mt-1 flex items-center gap-2 text-neutral-600">
                        <span>{shop.slug}</span>
                        <ShopStatusBadge status={shop.status} />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <a
                        href={shop.siteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-800 underline-offset-2 hover:underline"
                      >
                        {displayUrl(shop.siteUrl)} ↗
                      </a>
                    </td>
                    <td className="px-4 py-3">
                      {shop.customDomain && shop.domainStatus ? (
                        <div className="flex flex-col items-start gap-1">
                          <span>{shop.customDomain}</span>
                          <DomainStatusBadge status={shop.domainStatus} />
                        </div>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="max-w-56 px-4 py-3 break-words text-neutral-700">
                      {shop.ownerEmails.length > 0 ? (
                        shop.ownerEmails.map((e) => <div key={e}>{e}</div>)
                      ) : (
                        <span className="text-amber-800">{t("noOwners")}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{shop.bookings.total}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {shop.bookings.last30Days}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{shop.bookings.upcoming}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
