import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SettingsEditor } from "@/components/dashboard/settings/SettingsEditor";
import { getShopSettingsPage } from "@/server/dashboard/catalog";
import { requireOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.nav");
  return { title: t("settings") };
}

export default async function SettingsPage() {
  const [{ email, shop }, data] = await Promise.all([requireOwner(), getShopSettingsPage()]);
  return <SettingsEditor data={data} email={email} siteUrl={shop.siteUrl} />;
}
