"use client";

import { useTranslations } from "next-intl";
import { useBookingFormat } from "@/components/booking/format";
import { minutesToTime, timeToMinutes } from "@/core/availability/time";

export { SHOP_TIME_ZONE, formatPhone, instantToLocalDate } from "@/components/booking/format";

/** Weekdays in display order: Monday first (D-21); values stay 0 = Sunday … 6 = Saturday. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/**
 * Dashboard formatters: everything from the booking UI (prices, dates with
 * the Georgian Intl fallback, times in Asia/Tbilisi) plus weekday names and
 * human durations ("2 სთ", "1 დღე").
 */
export function useDashboardFormat() {
  const base = useBookingFormat();
  const t = useTranslations("dashboard.format");
  const weekdays = t("weekdays").split(" ");

  return {
    ...base,
    /** 0 = Sunday … 6 = Saturday → full name. */
    weekdayName: (weekday: number) => weekdays[weekday],
    /** Minutes → "45 წთ" / "2 სთ" / "1 სთ 30 წთ" / "2 დღე". */
    span: (min: number) => {
      if (min > 0 && min % 1440 === 0) return t("days", { count: min / 1440 });
      if (min >= 60 && min % 60 === 0) return t("hours", { count: min / 60 });
      if (min > 60) return t("hoursMinutes", { hours: Math.floor(min / 60), minutes: min % 60 });
      return t("minutes", { count: min });
    },
    /** "10:00–10:30". */
    timeRange: (start: string, end: string) => `${start}–${end}`,
  };
}

/** "HH:mm" + minutes, clamped to the same day. */
export function addMinutesToTime(time: string, minutes: number): string {
  return minutesToTime(Math.min(Math.max(timeToMinutes(time) + minutes, 0), 1439));
}
