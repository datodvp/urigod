import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { StaffList } from "@/components/dashboard/ListPieces";
import { listStaff } from "@/server/dashboard/catalog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.nav");
  return { title: t("staff") };
}

export default async function StaffPage() {
  return <StaffList staff={await listStaff()} />;
}
