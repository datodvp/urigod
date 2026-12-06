import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/PageTitle";
import { StaffProfileForm } from "@/components/dashboard/staff/StaffProfileForm";
import { requireOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.staff");
  return { title: t("newTitle") };
}

/** New staff member: profile only; photo, services, hours and time off follow on the edit page. */
export default async function NewStaffPage() {
  await requireOwner();
  const t = await getTranslations("dashboard.staff");
  return (
    <>
      <PageTitle title={t("newTitle")} backHref="/staff" />
      <p className="mb-4 max-w-xl text-sm text-neutral-600">{t("newHint")}</p>
      <StaffProfileForm />
    </>
  );
}
