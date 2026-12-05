import { getTranslations } from "next-intl/server";

/** Placeholder until Milestone 4. */
export default async function DashboardPage() {
  const t = await getTranslations("dashboard");
  return (
    <main className="mx-auto w-full max-w-md p-6">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="mt-2 text-neutral-600">{t("comingSoon")}</p>
    </main>
  );
}
