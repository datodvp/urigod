/**
 * Calendar ranges and weekly working hours for the owner dashboard. Pure.
 *
 * Weeks start on Monday (Georgian convention). Weekdays are 0 = Sunday …
 * 6 = Saturday everywhere (JS getDay, Postgres dow).
 */
import { addDays, localToUtcMs, minutesToTime, weekdayOf } from "../availability/time";
import type { LocalDate, LocalTime } from "../availability/types";

export interface WeeklyRange {
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** Minutes from local midnight, inclusive. */
  startMin: number;
  /** Minutes from local midnight, exclusive (max 1440). */
  endMin: number;
}

/** The Monday of the week containing `date`. */
export function mondayOf(date: LocalDate): LocalDate {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

/** Local dates shown by the calendar: the day itself, or Monday..Sunday of its week. */
export function calendarDates(view: "day" | "week", date: LocalDate): LocalDate[] {
  if (view === "day") return [date];
  const monday = mondayOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** [local midnight of the first date, local midnight after the last date) as UTC instants. */
export function dateRangeInstants(dates: LocalDate[], tz: string): { from: Date; to: Date } {
  if (dates.length === 0) throw new Error("dateRangeInstants: no dates");
  return {
    from: new Date(localToUtcMs(dates[0], 0, tz)),
    to: new Date(localToUtcMs(addDays(dates[dates.length - 1], 1), 0, tz)),
  };
}

/** Weekly ranges → concrete per-date ranges, sorted by date then start. */
export function expandWorkingHours(
  dates: LocalDate[],
  ranges: WeeklyRange[],
): { date: LocalDate; start: LocalTime; end: LocalTime }[] {
  const sorted = [...ranges].sort((a, b) => a.startMin - b.startMin);
  const out: { date: LocalDate; start: LocalTime; end: LocalTime }[] = [];
  for (const date of dates) {
    const wd = weekdayOf(date);
    for (const r of sorted) {
      if (r.weekday === wd) {
        out.push({ date, start: minutesToTime(r.startMin), end: minutesToTime(r.endMin) });
      }
    }
  }
  return out;
}

/**
 * True when two ranges on the same weekday overlap or touch. Touching ranges
 * (10–14 + 14–20) must be entered as one (10–20), so the engine never has to
 * merge ranges. Mirrors public.set_working_hours ('overlapping_ranges').
 */
export function hasOverlappingRanges(ranges: WeeklyRange[]): boolean {
  const sorted = [...ranges].sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.weekday === prev.weekday && cur.startMin <= prev.endMin) return true;
  }
  return false;
}
