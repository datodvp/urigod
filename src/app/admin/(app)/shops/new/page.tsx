import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CreateShopForm } from "@/components/admin/CreateShopForm";
import { PageTitle } from "@/components/dashboard/PageTitle";
import { slugSiteUrlPattern } from "@/server/admin/shops";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.create");
  return { title: t("title") };
}

/** "/shops/new": create a shop (+ optional owner invite). */
export default async function NewShopPage() {
  const pattern = await slugSiteUrlPattern();
  const t = await getTranslations("admin.create");
  return (
    <div className="max-w-xl">
      <PageTitle title={t("title")} backHref="/" />
      <CreateShopForm siteUrlPattern={pattern} />
    </div>
  );
}
