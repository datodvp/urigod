import { addDays, localDateOf, localMinutesOf, timeToMinutes } from "@/core/availability/time";
import type {
  CalendarBooking,
  CalendarQuery,
  CalendarStaff,
  LocalDate,
} from "@/lib/dashboard-contract";

export const SHOP_TZ = "Asia/Tbilisi";

/** Calendar URL ("/?view=…&date=…&staff=…") with some params changed. */
export function calendarHref(query: CalendarQuery, patch: Partial<CalendarQuery> = {}): string {
  const q = { ...query, ...patch };
  const params = new URLSearchParams({ view: q.view, date: q.date });
  if (q.staffId) params.set("staff", q.staffId);
  return `/?${params.toString()}`;
}

/** Prev/next target: ±1 day in day view, ±7 days in week view. */
export function shiftDate(query: CalendarQuery, direction: -1 | 1): LocalDate {
  return addDays(query.date, direction * (query.view === "week" ? 7 : 1));
}

/** The part of an interval [startAt, endAt) that lies on `date`, in minutes from local midnight. */
export function minutesOnDate(
  startAt: string,
  endAt: string,
  date: LocalDate,
): { start: number; end: number } | null {
  const startDate = localDateOf(new Date(startAt), SHOP_TZ);
  const endDate = localDateOf(new Date(endAt), SHOP_TZ);
  if (startDate > date || endDate < date) return null;
  const start = startDate < date ? 0 : localMinutesOf(new Date(startAt), SHOP_TZ);
  const end = endDate > date ? 1440 : localMinutesOf(new Date(endAt), SHOP_TZ);
  return end > start ? { start, end } : null;
}

/** Bookings that start on `date` (local), sorted by start. */
export function bookingsStartingOn(bookings: CalendarBooking[], date: LocalDate) {
  return bookings
    .filter((b) => localDateOf(new Date(b.startAt), SHOP_TZ) === date)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}

/**
 * Visible hour range of the day timeline: covers every working range and
 * booking of the shown staff, rounded to whole hours; 09:00–21:00 when the
 * day is empty.
 */
export function visibleHours(
  staff: CalendarStaff[],
  bookings: CalendarBooking[],
  date: LocalDate,
): { startMin: number; endMin: number } {
  let start = Infinity;
  let end = -Infinity;
  for (const s of staff) {
    for (const h of s.hours) {
      if (h.date !== date) continue;
      start = Math.min(start, timeToMinutes(h.start));
      end = Math.max(end, timeToMinutes(h.end));
    }
  }
  for (const b of bookings) {
    const m = minutesOnDate(b.startAt, b.endAt, date);
    if (!m) continue;
    start = Math.min(start, m.start);
    end = Math.max(end, m.end);
  }
  if (!Number.isFinite(start)) return { startMin: 9 * 60, endMin: 21 * 60 };
  return {
    startMin: Math.floor(start / 60) * 60,
    endMin: Math.min(1440, Math.max(Math.ceil(end / 60) * 60, Math.floor(start / 60) * 60 + 60)),
  };
}

/** Booking block colours per status. */
export const STATUS_STYLES: Record<CalendarBooking["status"], string> = {
  booked: "border-sky-600 bg-sky-50 text-sky-950",
  done: "border-emerald-600 bg-emerald-50 text-emerald-950",
  no_show: "border-amber-600 bg-amber-50 text-amber-950",
  cancelled: "border-neutral-400 bg-neutral-50 text-neutral-500 line-through opacity-70",
};

export const STATUS_BADGE: Record<CalendarBooking["status"], string> = {
  booked: "bg-sky-100 text-sky-900",
  done: "bg-emerald-100 text-emerald-900",
  no_show: "bg-amber-100 text-amber-900",
  cancelled: "bg-neutral-200 text-neutral-700",
};
