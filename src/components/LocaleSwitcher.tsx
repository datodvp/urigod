"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { locales } from "@/i18n/config";

const LABELS: Record<(typeof locales)[number], string> = { ka: "ქარ", en: "ENG" };

export function LocaleSwitcher() {
  const current = useLocale();
  const t = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <div role="group" aria-label={t("language")} className="flex gap-1 text-xs">
      {locales.map((locale) => (
        <button
          key={locale}
          type="button"
          disabled={pending || locale === current}
          aria-pressed={locale === current}
          onClick={() =>
            startTransition(async () => {
              await setLocale(locale);
              router.refresh();
            })
          }
          className="rounded px-2 py-1 font-medium text-neutral-600 disabled:cursor-default aria-pressed:bg-neutral-900 aria-pressed:text-white"
        >
          {LABELS[locale]}
        </button>
      ))}
    </div>
  );
}
