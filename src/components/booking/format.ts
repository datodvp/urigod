"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import type { LocalDate } from "@/core/availability/types";

export const SHOP_TIME_ZONE = "Asia/Tbilisi";

/** Noon UTC is the same calendar day in Tbilisi (UTC+4), so formatting is safe. */
export function localDateToInstant(date: LocalDate): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** The shop-local calendar date of an instant ("YYYY-MM-DD"); needs no locale data. */
export function instantToLocalDate(iso: string): LocalDate {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/** "+995555123456" → "+995 555 12 34 56" (other formats are returned as-is). */
export function formatPhone(e164: string): string {
  const m = /^\+995(\d{3})(\d{2})(\d{2})(\d{2})$/.exec(e164);
  return m ? `+995 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164;
}

/** "+995555123456" → "+995 555 •• •• 56". */
export function maskPhone(e164: string): string {
  const m = /^\+995(\d{3})\d{4}(\d{2})$/.exec(e164);
  return m ? `+995 ${m[1]} •• •• ${m[2]}` : e164;
}

const supportCache = new Map<string, boolean>();

/** Some browsers ship trimmed ICU data without Georgian; Intl then silently falls back to English. */
function intlSupports(locale: string): boolean {
  let ok = supportCache.get(locale);
  if (ok === undefined) {
    try {
      ok = Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
    } catch {
      ok = false;
    }
    supportCache.set(locale, ok);
  }
  return ok;
}

/**
 * Locale-aware formatters for the booking UI, always in the shop's time zone.
 * Uses next-intl's formatter, with a message-based fallback for weekday and
 * month names when the browser has no data for the locale.
 */
export function useBookingFormat() {
  const format = useFormatter();
  const locale = useLocale();
  const t = useTranslations("booking");
  const native = intlSupports(locale);

  const weekdays = t("fallbackWeekdays").split(" ");
  const months = t("fallbackMonths").split(" ");
  const parts = (date: LocalDate) => {
    const d = localDateToInstant(date);
    return {
      weekday: weekdays[d.getUTCDay()],
      day: String(d.getUTCDate()),
      month: months[d.getUTCMonth()],
    };
  };

  /** "სამ, 8 დეკ" / "Tue, Dec 8". */
  const localDate = (date: LocalDate) =>
    native
      ? format.dateTime(localDateToInstant(date), {
          weekday: "short",
          day: "numeric",
          month: "short",
          timeZone: SHOP_TIME_ZONE,
        })
      : t("fallbackDate", parts(date));

  return {
    price: (gel: number) => t("price", { price: gel }),
    duration: (min: number) => t("minutes", { count: min }),
    localDate,
    weekdayShort: (date: LocalDate) =>
      native
        ? format.dateTime(localDateToInstant(date), {
            weekday: "short",
            timeZone: SHOP_TIME_ZONE,
          })
        : parts(date).weekday,
    dayOfMonth: (date: LocalDate) => parts(date).day,
    instantDate: (iso: string) => localDate(instantToLocalDate(iso)),
    instantTime: (iso: string) =>
      format.dateTime(new Date(iso), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: SHOP_TIME_ZONE,
      }),
  };
}
