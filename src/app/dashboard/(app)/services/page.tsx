import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ServiceList } from "@/components/dashboard/ListPieces";
import { listServices } from "@/server/dashboard/catalog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.nav");
  return { title: t("services") };
}

export default async function ServicesPage() {
  return <ServiceList services={await listServices()} />;
}
