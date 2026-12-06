import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ServiceForm } from "@/components/dashboard/ServiceForm";
import { PageTitle } from "@/components/dashboard/PageTitle";
import { requireOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.services");
  return { title: t("newTitle") };
}

export default async function NewServicePage() {
  await requireOwner();
  const t = await getTranslations("dashboard.services");
  return (
    <>
      <PageTitle title={t("newTitle")} backHref="/services" />
      <ServiceForm />
    </>
  );
}
