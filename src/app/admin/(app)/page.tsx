import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ShopsOverview } from "@/components/admin/ShopsOverview";
import { listShops } from "@/server/admin/shops";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.shops");
  return { title: t("title") };
}

/** "/": every shop with status, domain, owners and booking counts. */
export default async function ShopsPage() {
  const shops = await listShops();
  const t = await getTranslations("admin.shops");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold">{t("title")}</h1>
        <Link
          href="/shops/new"
          className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl bg-neutral-900 px-4 text-sm font-semibold text-white active:bg-neutral-700"
        >
          <span aria-hidden>+</span> {t("new")}
        </Link>
      </div>
      <ShopsOverview shops={shops} />
    </div>
  );
}
