"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { locales } from "@/i18n/config";

const LABELS: Record<(typeof locales)[number], string> = { ka: "ქარ", en: "ENG" };

/** `size="lg"` gives 44px tap targets (dashboard). */
export function LocaleSwitcher({ size = "sm" }: { size?: "sm" | "lg" }) {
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
          className={`rounded font-medium text-neutral-600 disabled:cursor-default aria-pressed:bg-neutral-900 aria-pressed:text-white ${
            size === "lg" ? "min-h-11 min-w-11 px-2 text-sm" : "px-2 py-1"
          }`}
        >
          {LABELS[locale]}
        </button>
      ))}
    </div>
  );
}
