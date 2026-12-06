import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageTitle } from "@/components/dashboard/PageTitle";
import { ServiceForm } from "@/components/dashboard/ServiceForm";
import { listServices } from "@/server/dashboard/catalog";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.services");
  return { title: t("editTitle") };
}

/** Edit one service (looked up in the owner's own list, so other shops' ids 404). */
export default async function EditServicePage({ params }: PageProps<"/dashboard/services/[id]">) {
  const { id } = await params;
  const service = (await listServices()).find((s) => s.id === id);
  if (!service) notFound();
  const t = await getTranslations("dashboard.services");
  return (
    <>
      <PageTitle title={t("editTitle")} backHref="/services" />
      <ServiceForm key={service.id} service={service} />
    </>
  );
}
