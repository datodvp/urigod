import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DomainSection } from "@/components/admin/DomainSection";
import { OwnersSection } from "@/components/admin/OwnersSection";
import { ShopHeader } from "@/components/admin/ShopHeader";
import { getShopDetail, slugSiteUrlPattern } from "@/server/admin/shops";

export async function generateMetadata({
  params,
}: PageProps<"/admin/shops/[id]">): Promise<Metadata> {
  const shop = await getShopDetail((await params).id);
  const t = await getTranslations("admin.common");
  return { title: shop?.name ?? t("notFoundTitle") };
}

/** "/shops/[id]": status, links, owners, custom domain. */
export default async function ShopDetailPage({ params }: PageProps<"/admin/shops/[id]">) {
  const { id } = await params;
  const [shop, pattern] = await Promise.all([getShopDetail(id), slugSiteUrlPattern()]);
  if (!shop) notFound();
  const slugUrl = pattern.replace("{slug}", shop.slug);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <ShopHeader shop={shop} slugUrl={slugUrl} />
      <OwnersSection shopId={shop.id} owners={shop.owners} />
      <DomainSection shopId={shop.id} domain={shop.domain} slugUrl={slugUrl} />
    </div>
  );
}
