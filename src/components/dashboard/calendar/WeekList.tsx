"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type {
  CalendarBooking,
  CalendarQuery,
  CalendarStaff,
  LocalDate,
} from "@/lib/dashboard-contract";
import { useDashboardFormat } from "../format";
import { STATUS_STYLES, bookingsStartingOn, calendarHref, minutesOnDate } from "./calendar-utils";

/**
 * Week view: Monday–Sunday, a compact list of bookings per day (2, 4 or 7
 * columns on wider screens). With a staff filter it also shows that person's hours
 * and time off for each day. A day heading opens the day view.
 */
export function WeekList({
  query,
  dates,
  today,
  staff,
  bookings,
  onOpen,
}: {
  query: CalendarQuery;
  dates: LocalDate[];
  today: LocalDate;
  staff: CalendarStaff[];
  bookings: CalendarBooking[];
  onOpen: (bookingId: string) => void;
}) {
  const t = useTranslations("dashboard.calendar");
  const f = useDashboardFormat();
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const filtered = query.staffId ? staff.find((s) => s.id === query.staffId) : undefined;

  return (
    <ol className="flex flex-col gap-3 md:grid md:grid-cols-2 md:items-start xl:grid-cols-4 2xl:grid-cols-7 2xl:gap-2">
      {dates.map((date) => {
        const day = bookingsStartingOn(bookings, date);
        const hours = filtered?.hours.filter((h) => h.date === date) ?? [];
        const off = filtered?.timeOff.filter((o) => minutesOnDate(o.startAt, o.endAt, date)) ?? [];
        const isToday = date === today;
        return (
          <li
            key={date}
            className={`flex min-w-0 flex-col gap-2 rounded-xl border p-2 ${isToday ? "border-neutral-900" : "border-neutral-200"}`}
          >
            <Link
              href={calendarHref(query, { view: "day", date })}
              className="flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 active:bg-neutral-100"
            >
              <span className="font-semibold">{f.localDate(date)}</span>
              {isToday ? (
                <span className="rounded-full bg-neutral-900 px-2 py-0.5 text-xs font-medium text-white">
                  {t("today")}
                </span>
              ) : (
                <span className="text-sm text-neutral-500">
                  {t("bookingCount", { count: day.length })}
                </span>
              )}
            </Link>
            {filtered && (
              <p className="px-2 text-xs text-neutral-600">
                {hours.length
                  ? hours.map((h) => f.timeRange(h.start, h.end)).join(", ")
                  : t("dayOff")}
                {off.length > 0 && ` · ${t("timeOff")}`}
              </p>
            )}
            {day.length === 0 ? (
              <p className="px-2 pb-1 text-sm text-neutral-500">{t("noBookingsShort")}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {day.map((b) => (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(b.id)}
                      className={`flex min-h-11 w-full flex-col justify-center rounded-md border-l-4 px-2 py-1 text-left text-sm ${STATUS_STYLES[b.status]}`}
                    >
                      <span className="flex w-full gap-2">
                        <span className="shrink-0 font-semibold tabular-nums">
                          {f.instantTime(b.startAt)}
                        </span>
                        <span className="min-w-0 truncate">{b.serviceName}</span>
                      </span>
                      <span className="block w-full truncate text-xs">
                        {b.customerName || t("walkIn")}
                        {!query.staffId && ` · ${staffName.get(b.staffId) ?? ""}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
