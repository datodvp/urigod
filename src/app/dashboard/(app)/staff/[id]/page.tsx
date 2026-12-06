import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { StaffEditor } from "@/components/dashboard/staff/StaffEditor";
import { DEFAULT_TIMEZONE, localDateOf } from "@/core/availability/time";
import { getStaffDetail } from "@/server/dashboard/catalog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.staff");
  return { title: t("editTitle") };
}

export default async function EditStaffPage({ params }: PageProps<"/dashboard/staff/[id]">) {
  const { id } = await params;
  const staff = await getStaffDetail(id);
  if (!staff) notFound();
  return (
    <StaffEditor key={staff.id} staff={staff} today={localDateOf(new Date(), DEFAULT_TIMEZONE)} />
  );
}
