import "server-only";
import {
  DEFAULT_TIMEZONE,
  addDays,
  computeAvailability,
  localDateOf,
  localToUtcMs,
  timeToMinutes,
  type AvailabilityData,
  type AvailabilityQuery,
  type AvailabilityResult,
} from "@/core/availability";
import { adminDb } from "./db/admin";
import { getActiveShopById, type PublicShop } from "./shops";

/**
 * Thin data layer: loads what the pure engine needs for one shop and one
 * booking window. No business rules here.
 */
export async function loadAvailabilityData(
  shop: PublicShop,
  now: Date,
  tz: string = DEFAULT_TIMEZONE,
): Promise<AvailabilityData> {
  const db = adminDb();
  const today = localDateOf(now, tz);
  // Window plus one day of margin on each side for buffers / long time off.
  const from = new Date(localToUtcMs(addDays(today, -1), 0, tz)).toISOString();
  const to = new Date(
    localToUtcMs(addDays(today, shop.settings.max_days_ahead + 1), 0, tz),
  ).toISOString();

  const [services, staff, staffServices, hours, timeOff, bookings] = await Promise.all([
    db
      .from("services")
      .select("id, duration_min, sort_order")
      .eq("shop_id", shop.id)
      .eq("active", true),
    db.from("staff").select("id, sort_order").eq("shop_id", shop.id).eq("active", true),
    db.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
    db
      .from("working_hours")
      .select("staff_id, weekday, start_time, end_time")
      .eq("shop_id", shop.id),
    db
      .from("time_off")
      .select("staff_id, start_at, end_at")
      .eq("shop_id", shop.id)
      .lt("start_at", to)
      .gt("end_at", from),
    db
      .from("bookings")
      .select("staff_id, start_at, end_at")
      .eq("shop_id", shop.id)
      .neq("status", "cancelled")
      .lt("start_at", to)
      .gt("end_at", from),
  ]);
  for (const r of [services, staff, staffServices, hours, timeOff, bookings]) {
    if (r.error) throw r.error;
  }

  const serviceIdsByStaff = new Map<string, string[]>();
  for (const row of staffServices.data ?? []) {
    const list = serviceIdsByStaff.get(row.staff_id) ?? [];
    list.push(row.service_id);
    serviceIdsByStaff.set(row.staff_id, list);
  }

  return {
    settings: {
      slotStep: shop.settings.slot_step,
      minNoticeMin: shop.settings.min_notice_min,
      maxDaysAhead: shop.settings.max_days_ahead,
      bufferMin: shop.settings.buffer_min,
    },
    services: (services.data ?? []).map((s) => ({
      id: s.id,
      durationMin: s.duration_min,
      sortOrder: s.sort_order,
    })),
    staff: (staff.data ?? []).map((s) => ({
      id: s.id,
      sortOrder: s.sort_order,
      serviceIds: serviceIdsByStaff.get(s.id) ?? [],
    })),
    workingHours: (hours.data ?? []).map((h) => ({
      staffId: h.staff_id,
      weekday: h.weekday,
      startMin: pgTimeToMinutes(h.start_time),
      endMin: pgTimeToMinutes(h.end_time),
    })),
    timeOff: (timeOff.data ?? []).map((t) => ({
      staffId: t.staff_id,
      start: new Date(t.start_at),
      end: new Date(t.end_at),
    })),
    bookings: (bookings.data ?? []).map((b) => ({
      staffId: b.staff_id,
      start: new Date(b.start_at),
      end: new Date(b.end_at),
    })),
  };
}

/** Postgres `time` ("10:00:00", or "24:00:00") → minutes from midnight. */
function pgTimeToMinutes(value: string): number {
  const hhmm = value.slice(0, 5);
  return hhmm === "24:00" ? 1440 : timeToMinutes(hhmm);
}

/** Entry point used by all three booking paths. */
export async function getAvailability(
  params: { shopId: string } & AvailabilityQuery,
  now: Date = new Date(),
): Promise<AvailabilityResult | null> {
  const shop = await getActiveShopById(params.shopId);
  if (!shop) return null;
  const data = await loadAvailabilityData(shop, now);
  return computeAvailability(data, params, now);
}
