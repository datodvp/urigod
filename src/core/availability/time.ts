import { TZDate } from "@date-fns/tz";
import type { LocalDate, LocalTime } from "./types";

/** Every shop is in Georgia for now. Kept as a parameter so it can become per-shop. */
export const DEFAULT_TIMEZONE = "Asia/Tbilisi";

export const MINUTE_MS = 60_000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isLocalDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isLocalTime(value: string): boolean {
  return TIME_RE.test(value);
}

function parseDate(date: LocalDate): [number, number, number] {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Invalid local date: ${date}`);
  return [+m[1], +m[2], +m[3]];
}

/** "HH:mm" → minutes from midnight. */
export function timeToMinutes(time: LocalTime): number {
  const m = TIME_RE.exec(time);
  if (!m) throw new Error(`Invalid local time: ${time}`);
  return +m[1] * 60 + +m[2];
}

/** Minutes from midnight → "HH:mm". */
export function minutesToTime(minutes: number): LocalTime {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Calendar arithmetic on local dates (time-zone independent). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: LocalDate): number {
  const [y, m, d] = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** The local calendar date of an instant. */
export function localDateOf(instant: Date | number, tz: string): LocalDate {
  const z = new TZDate(typeof instant === "number" ? instant : instant.getTime(), tz);
  return `${z.getFullYear()}-${String(z.getMonth() + 1).padStart(2, "0")}-${String(
    z.getDate(),
  ).padStart(2, "0")}`;
}

/** Minutes from local midnight of an instant. */
export function localMinutesOf(instant: Date | number, tz: string): number {
  const z = new TZDate(typeof instant === "number" ? instant : instant.getTime(), tz);
  return z.getHours() * 60 + z.getMinutes();
}

/** Local date + minutes from local midnight → UTC epoch ms. `minutes` may be 1440. */
export function localToUtcMs(date: LocalDate, minutes: number, tz: string): number {
  const [y, m, d] = parseDate(date);
  return new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, tz).getTime();
}

/** Bookable local days: today (in `tz`) through today + days - 1. */
export function bookingWindow(now: Date | number, days: number, tz: string): LocalDate[] {
  const today = localDateOf(now, tz);
  const window: LocalDate[] = [];
  for (let i = 0; i < days; i++) window.push(addDays(today, i));
  return window;
}
