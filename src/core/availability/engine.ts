import {
  DEFAULT_TIMEZONE,
  MINUTE_MS,
  addDays,
  isLocalDate,
  isLocalTime,
  localDateOf,
  localMinutesOf,
  localToUtcMs,
  minutesToTime,
  timeToMinutes,
  weekdayOf,
} from "./time";
import type {
  AvailabilityData,
  AvailabilityQuery,
  AvailabilityResult,
  EngineService,
  EngineStaff,
  LocalDate,
  LocalTime,
} from "./types";

/**
 * A booking is a (staff, service, start) triple. A triple is *feasible* when:
 *   - the staff member performs the service,
 *   - start is on the slot grid, ≥ now + minimum notice, and inside the window,
 *   - [start, start + duration) lies inside one (merged) working range,
 *   - it overlaps no time off and no booking widened by the buffer.
 *
 * Every list the booking UI needs is a projection of the feasible triples that
 * match the current filters, which is why the customer can never reach a dead
 * end whichever order they choose. Before a service is chosen, "some service
 * fits" is the same as "the staff member's shortest service fits", which is the
 * path-3 rule.
 */

type Interval = [start: number, end: number]; // epoch ms, half-open

interface Context {
  tz: string;
  data: AvailabilityData;
  window: LocalDate[];
  earliestStartMs: number;
  staffById: Map<string, EngineStaff>;
  serviceById: Map<string, EngineService>;
  freeCache: Map<string, Interval[]>;
}

function createContext(data: AvailabilityData, now: Date, tz: string): Context {
  const today = localDateOf(now, tz);
  const window: LocalDate[] = [];
  for (let i = 0; i < data.settings.maxDaysAhead; i++) window.push(addDays(today, i));

  const staff = [...data.staff].sort(bySortOrder);
  const services = [...data.services].sort(bySortOrder);

  return {
    tz,
    data: { ...data, staff, services },
    window,
    earliestStartMs: now.getTime() + data.settings.minNoticeMin * MINUTE_MS,
    staffById: new Map(staff.map((s) => [s.id, s])),
    serviceById: new Map(services.map((s) => [s.id, s])),
    freeCache: new Map(),
  };
}

function bySortOrder(a: { sortOrder: number; id: string }, b: { sortOrder: number; id: string }) {
  return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
}

/** Sort and merge overlapping or touching intervals. */
function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

/** `ranges` minus `blocks`; both sorted/merged. */
function subtractIntervals(ranges: Interval[], blocks: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [rs, re] of ranges) {
    let cursor = rs;
    for (const [bs, be] of blocks) {
      if (be <= cursor || bs >= re) continue;
      if (bs > cursor) out.push([cursor, bs]);
      cursor = Math.max(cursor, be);
      if (cursor >= re) break;
    }
    if (cursor < re) out.push([cursor, re]);
  }
  return out;
}

/** Free intervals of one staff member on one local day. */
function freeIntervals(ctx: Context, staffId: string, date: LocalDate): Interval[] {
  const key = `${staffId}|${date}`;
  const cached = ctx.freeCache.get(key);
  if (cached) return cached;

  const weekday = weekdayOf(date);
  const working = mergeIntervals(
    ctx.data.workingHours
      .filter((w) => w.staffId === staffId && w.weekday === weekday && w.endMin > w.startMin)
      .map((w): Interval => [
        localToUtcMs(date, w.startMin, ctx.tz),
        localToUtcMs(date, w.endMin, ctx.tz),
      ]),
  );

  let free: Interval[] = [];
  if (working.length > 0) {
    const dayStart = working[0][0];
    const dayEnd = working[working.length - 1][1];
    const bufferMs = ctx.data.settings.bufferMin * MINUTE_MS;
    const blocks = mergeIntervals([
      ...ctx.data.timeOff
        .filter((t) => t.staffId === staffId)
        .map((t): Interval => [t.start.getTime(), t.end.getTime()]),
      ...ctx.data.bookings
        .filter((b) => b.staffId === staffId)
        .map((b): Interval => [b.start.getTime() - bufferMs, b.end.getTime() + bufferMs]),
    ]).filter(([s, e]) => e > dayStart && s < dayEnd);
    free = subtractIntervals(working, blocks);
  }

  ctx.freeCache.set(key, free);
  return free;
}

/** How many minutes the staff member is free from this start, 0 if not bookable. */
function freeMinutesAt(ctx: Context, staffId: string, date: LocalDate, minute: number): number {
  const t = localToUtcMs(date, minute, ctx.tz);
  if (t < ctx.earliestStartMs) return 0;
  for (const [s, e] of freeIntervals(ctx, staffId, date)) {
    if (t >= s && t < e) return Math.floor((e - t) / MINUTE_MS);
  }
  return 0;
}

function slotMinutes(ctx: Context): number[] {
  const out: number[] = [];
  for (let m = 0; m < 1440; m += ctx.data.settings.slotStep) out.push(m);
  return out;
}

function performs(staff: EngineStaff, serviceId: string): boolean {
  return staff.serviceIds.includes(serviceId);
}

interface Filter {
  staff: EngineStaff[];
  services: EngineService[];
  dates: LocalDate[];
  /** A single start minute, or every slot of the day. */
  minute?: number;
}

/** Does at least one feasible triple match the filter? */
function anyFeasible(ctx: Context, f: Filter): boolean {
  const minutes = f.minute === undefined ? slotMinutes(ctx) : [f.minute];
  const serviceIds = new Set(f.services.map((s) => s.id));

  // Shortest duration each staff member could do within the service filter.
  const candidates = f.staff
    .map((st) => {
      const durations = ctx.data.services
        .filter((sv) => serviceIds.has(sv.id) && performs(st, sv.id))
        .map((sv) => sv.durationMin);
      return { staffId: st.id, minDuration: durations.length ? Math.min(...durations) : Infinity };
    })
    .filter((c) => c.minDuration !== Infinity);
  if (candidates.length === 0) return false;

  for (const date of f.dates) {
    for (const minute of minutes) {
      for (const c of candidates) {
        if (freeMinutesAt(ctx, c.staffId, date, minute) >= c.minDuration) return true;
      }
    }
  }
  return false;
}

function isOnGrid(ctx: Context, minute: number): boolean {
  return minute % ctx.data.settings.slotStep === 0;
}

/**
 * The single availability function behind all three booking paths.
 *
 * Unknown ids, a date outside the window, or an off-grid time simply produce
 * "nothing available" rather than an error; validate input before calling.
 */
export function computeAvailability(
  data: AvailabilityData,
  query: AvailabilityQuery,
  now: Date,
  tz: string = DEFAULT_TIMEZONE,
): AvailabilityResult {
  const ctx = createContext(data, now, tz);
  const { staff: allStaff, services: allServices } = ctx.data;

  const date = query.date && isLocalDate(query.date) ? query.date : undefined;
  const dateInWindow = date !== undefined && ctx.window.includes(date);
  const minute =
    date && query.time && isLocalTime(query.time) ? timeToMinutes(query.time) : undefined;
  const minuteValid = minute === undefined || isOnGrid(ctx, minute);

  const staffFilter = query.staffId ? allStaff.filter((s) => s.id === query.staffId) : allStaff;
  const serviceFilter = query.serviceId
    ? allServices.filter((s) => s.id === query.serviceId)
    : allServices;
  const dateFilter = date ? (dateInWindow ? [date] : []) : ctx.window;
  const timeOk = minuteValid;

  const services = allServices.map((sv) => ({
    id: sv.id,
    available:
      timeOk && anyFeasible(ctx, { staff: staffFilter, services: [sv], dates: dateFilter, minute }),
  }));

  const staff = allStaff.map((st) => ({
    id: st.id,
    available:
      timeOk &&
      anyFeasible(ctx, { staff: [st], services: serviceFilter, dates: dateFilter, minute }),
  }));

  // The date list ignores the chosen date/time so the customer can switch days.
  const dates = ctx.window.map((d) => ({
    date: d,
    available: anyFeasible(ctx, { staff: staffFilter, services: serviceFilter, dates: [d] }),
  }));

  // Slots ignore the chosen time so the customer can switch times.
  const slots: LocalTime[] = [];
  if (date && dateInWindow) {
    for (const m of slotMinutes(ctx)) {
      if (
        anyFeasible(ctx, { staff: staffFilter, services: serviceFilter, dates: [date], minute: m })
      ) {
        slots.push(minutesToTime(m));
      }
    }
  }

  return { services, staff, dates, slots };
}

export type SlotCheck =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "unknown_staff"
        | "unknown_service"
        | "service_not_offered"
        | "too_soon"
        | "too_far"
        | "not_on_slot"
        | "slot_unavailable";
    };

/** Can this exact booking be made? Used by the server before writing. */
export function checkSlot(
  data: AvailabilityData,
  booking: { staffId: string; serviceId: string; start: Date },
  now: Date,
  tz: string = DEFAULT_TIMEZONE,
): SlotCheck {
  const ctx = createContext(data, now, tz);
  const staff = ctx.staffById.get(booking.staffId);
  if (!staff) return { ok: false, reason: "unknown_staff" };
  const service = ctx.serviceById.get(booking.serviceId);
  if (!service) return { ok: false, reason: "unknown_service" };
  if (!performs(staff, service.id)) return { ok: false, reason: "service_not_offered" };

  const t = booking.start.getTime();
  if (t < ctx.earliestStartMs) return { ok: false, reason: "too_soon" };
  const date = localDateOf(t, tz);
  if (!ctx.window.includes(date)) return { ok: false, reason: "too_far" };
  const minute = localMinutesOf(t, tz);
  if (!isOnGrid(ctx, minute) || t % MINUTE_MS !== 0) return { ok: false, reason: "not_on_slot" };

  return freeMinutesAt(ctx, staff.id, date, minute) >= service.durationMin
    ? { ok: true }
    : { ok: false, reason: "slot_unavailable" };
}

/**
 * "Any professional": among staff who can do the service at that time, pick
 * the one with the fewest bookings that local day; ties → sort order.
 * Returns every candidate in preference order so the caller can fall back to
 * the next one if the first loses a race at write time.
 */
export function rankStaffForAny(
  data: AvailabilityData,
  booking: { serviceId: string; date: LocalDate; time: LocalTime },
  now: Date,
  tz: string = DEFAULT_TIMEZONE,
): string[] {
  const ctx = createContext(data, now, tz);
  const service = ctx.serviceById.get(booking.serviceId);
  if (!service || !isLocalDate(booking.date) || !isLocalTime(booking.time)) return [];
  if (!ctx.window.includes(booking.date)) return [];
  const minute = timeToMinutes(booking.time);
  if (!isOnGrid(ctx, minute)) return [];

  const bookingsThatDay = new Map<string, number>();
  for (const b of data.bookings) {
    if (localDateOf(b.start, tz) === booking.date) {
      bookingsThatDay.set(b.staffId, (bookingsThatDay.get(b.staffId) ?? 0) + 1);
    }
  }

  return ctx.data.staff
    .filter(
      (st) =>
        performs(st, service.id) &&
        freeMinutesAt(ctx, st.id, booking.date, minute) >= service.durationMin,
    )
    .map((st, index) => ({ id: st.id, count: bookingsThatDay.get(st.id) ?? 0, index }))
    .sort((a, b) => a.count - b.count || a.index - b.index)
    .map((c) => c.id);
}
