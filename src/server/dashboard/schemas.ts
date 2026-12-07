import "server-only";
import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  isLocalDate,
  isLocalTime,
  localToUtcMs,
  timeToMinutes,
} from "@/core/availability";
import type { BookingStatus } from "@/core/booking/status";
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  type CalendarQuery,
} from "@/lib/dashboard-contract";

/*
 * Zod schemas for every dashboard input (Server Actions and URL params).
 * Mirrors the comments in src/lib/dashboard-contract.ts and the DB CHECKs.
 */

const localDate = z.string().refine(isLocalDate, "invalid date");
const localTime = z.string().refine(isLocalTime, "invalid time");
const id = z.uuid();
const sortOrder = z.number().int().min(-1_000_000).max(1_000_000);

/** Optional free text: trimmed; blank → undefined. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

const validTimes = (a: unknown, b: unknown) =>
  typeof a === "string" && typeof b === "string" && isLocalTime(a) && isLocalTime(b);

export const idInput = z.object({ id });

// --- Calendar URL ----------------------------------------------------------

const calendarParams = {
  view: z.enum(["day", "week"]),
  date: localDate,
  staff: id,
};

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** URL search params → CalendarQuery; each invalid or missing param falls back to its default. */
export function parseCalendarQuery(
  params: Record<string, string | string[] | undefined>,
  today: string,
): CalendarQuery {
  const view = calendarParams.view.safeParse(first(params.view));
  const date = calendarParams.date.safeParse(first(params.date));
  const staff = calendarParams.staff.safeParse(first(params.staff));
  return {
    view: view.success ? view.data : "day",
    date: date.success ? date.data : today,
    ...(staff.success ? { staffId: staff.data } : {}),
  };
}

// --- Auth ------------------------------------------------------------------

export const signInInput = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(200),
});

// --- Bookings --------------------------------------------------------------

export const setBookingStatusInput = z.object({
  bookingId: id,
  status: z.enum(["booked", "done", "cancelled", "no_show"] satisfies BookingStatus[]),
});

export const manualBookingInput = z.object({
  staffId: id,
  serviceId: id,
  date: localDate,
  time: localTime,
  customerName: optionalText(100),
  /** Normalized in the action (invalid → "invalid_phone"). */
  customerPhone: optionalText(40),
});

// --- Services and staff ----------------------------------------------------

const priceGel = z
  .number()
  .min(0)
  .max(99999.99)
  .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "max 2 decimals")
  .transform((v) => Math.round(v * 100) / 100);

export const saveServiceInput = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  priceGel,
  durationMin: z.number().int().min(5).max(600).multipleOf(5),
  sortOrder,
  active: z.boolean(),
});

export const saveStaffInput = z.object({
  id: id.optional(),
  name: z.string().trim().min(1).max(100),
  sortOrder,
  active: z.boolean(),
});

export const setStaffServicesInput = z.object({
  staffId: id,
  serviceIds: z
    .array(id)
    .max(200) // same cap as public.set_staff_services
    .transform((ids) => [...new Set(ids)]),
});

export const workingRangeInput = z
  .object({
    weekday: z.number().int().min(0).max(6),
    start: localTime,
    end: localTime,
  })
  .refine(
    // Object refinements also run when a field failed; only compare valid times.
    (r) => !validTimes(r.start, r.end) || timeToMinutes(r.end) > timeToMinutes(r.start),
    "end must be after start",
  );

export const setWorkingHoursInput = z.object({
  staffId: id,
  ranges: z.array(workingRangeInput).max(50), // same cap as public.set_working_hours
});

const MAX_TIME_OFF_MS = 366 * 24 * 60 * 60_000;

/** Local start/end → UTC instants (Asia/Tbilisi). */
export function timeOffInstants(input: {
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
}): { start: Date; end: Date } {
  return {
    start: new Date(
      localToUtcMs(input.startDate, timeToMinutes(input.startTime), DEFAULT_TIMEZONE),
    ),
    end: new Date(localToUtcMs(input.endDate, timeToMinutes(input.endTime), DEFAULT_TIMEZONE)),
  };
}

export const addTimeOffInput = z
  .object({
    staffId: id,
    startDate: localDate,
    startTime: localTime,
    endDate: localDate,
    endTime: localTime,
    reason: optionalText(200),
  })
  .refine((t) => {
    if (
      !isLocalDate(t.startDate) ||
      !isLocalDate(t.endDate) ||
      !validTimes(t.startTime, t.endTime)
    ) {
      return true; // a field already failed
    }
    const { start, end } = timeOffInstants(t);
    const span = end.getTime() - start.getTime();
    return span > 0 && span <= MAX_TIME_OFF_MS;
  }, "end must be after start, at most 366 days");

// --- Settings --------------------------------------------------------------

export const saveShopProfileInput = z.object({
  name: z.string().trim().min(1).max(100),
  address: optionalText(200),
  /** Normalized in the action (invalid → "invalid_phone"). */
  phone: optionalText(40),
});

// --- Password (invite / reset links, change) -------------------------------

const fitsBcrypt = (p: string) => new TextEncoder().encode(p).length <= PASSWORD_MAX_BYTES;
const newPassword = z.string().min(PASSWORD_MIN_LENGTH).refine(fitsBcrypt, "too long");

export const setPasswordInput = z.object({ password: newPassword });

/** Signed-in owner changes their password (Milestone 7, src/lib/pilot-contract.ts). */
export const changePasswordInput = z.object({
  /** Any non-empty value up to the bcrypt limit; checked against Auth, not length rules. */
  currentPassword: z.string().min(1).refine(fitsBcrypt, "too long"),
  newPassword,
});

/** Query of GET /auth/confirm (one-time link from the super admin). */
export const confirmLinkQuery = z.object({
  token_hash: z.string().regex(/^[A-Za-z0-9_-]{8,256}$/),
  type: z.enum(["invite", "recovery"]),
});
