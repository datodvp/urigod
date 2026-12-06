import Link from "next/link";
import { getTranslations } from "next-intl/server";

export default async function DashboardNotFound() {
  const t = await getTranslations("dashboard.common");
  return (
    <div className="flex flex-col items-center gap-4 py-10 text-center">
      <h1 className="text-lg font-semibold">{t("notFoundTitle")}</h1>
      <p className="text-sm text-neutral-600">{t("notFoundText")}</p>
      <Link
        href="/"
        className="flex min-h-12 items-center rounded-xl bg-neutral-900 px-6 font-semibold text-white active:bg-neutral-700"
      >
        {t("toCalendar")}
      </Link>
    </div>
  );
}
