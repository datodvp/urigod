"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("dashboard.common");
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-center gap-4 py-10 text-center">
      <p className="text-neutral-700">{t("pageError")}</p>
      <button
        type="button"
        onClick={() => retry()}
        className="min-h-12 rounded-xl bg-neutral-900 px-6 font-semibold text-white active:bg-neutral-700"
      >
        {t("retry")}
      </button>
    </div>
  );
}
