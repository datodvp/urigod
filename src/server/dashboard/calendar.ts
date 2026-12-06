import "server-only";
import { DEFAULT_TIMEZONE, localDateOf } from "@/core/availability";
import { calendarDates, dateRangeInstants, expandWorkingHours } from "@/core/schedule/schedule";
import type {
  BookingSource,
  BookingStatus,
  CalendarBooking,
  CalendarData,
  CalendarStaff,
  ManualBookingOptions,
} from "@/lib/dashboard-contract";
import { userDb } from "../db/server";
import { requireOwner } from "./owner";
import { pgTimeToMinutes } from "./pg-time";
import { parseCalendarQuery } from "./schemas";

interface StaffRow {
  id: string;
  name: string;
  photo_url: string | null;
  sort_order: number;
  active: boolean;
}

interface BookingRow {
  id: string;
  staff_id: string;
  service_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  start_at: string;
  end_at: string;
  price_gel: number | string;
  status: BookingStatus;
  source: BookingSource;
}

const byOrderThenName = (
  a: { sort_order: number; name: string },
  b: { sort_order: number; name: string },
) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);

/**
 * Calendar page loader. `searchParams` are the raw URL params
 * (?view=day|week&date=YYYY-MM-DD&staff=<id>); anything invalid falls back to
 * the default (day, today, all staff). Runs with the owner's RLS session and
 * filters every query by the owner's shop id as well.
 */
/** Upper bound on bookings loaded for one calendar view. */
const CALENDAR_MAX_BOOKINGS = 1000;

export async function getCalendar(
  searchParams: Record<string, string | string[] | undefined>,
  now: Date = new Date(),
): Promise<CalendarData> {
  const { shop } = await requireOwner();
  const tz = DEFAULT_TIMEZONE;
  const today = localDateOf(now, tz);
  const query = parseCalendarQuery(searchParams, today);
  const dates = calendarDates(query.view, query.date);
  const { from, to } = dateRangeInstants(dates, tz);
  const db = await userDb();

  const [staffRes, servicesRes, bookingsRes] = await Promise.all([
    db
      .from("staff")
      .select("id, name, photo_url, sort_order, active")
      .eq("shop_id", shop.id)
      .overrideTypes<StaffRow[], { merge: false }>(),
    db.from("services").select("id, name").eq("shop_id", shop.id),
    db
      .from("bookings")
      .select(
        "id, staff_id, service_id, customer_name, customer_phone, start_at, end_at, price_gel, status, source",
      )
      .eq("shop_id", shop.id)
      .lt("start_at", to.toISOString())
      .gt("end_at", from.toISOString())
      .order("start_at", { ascending: true })
      // Far above any real week; keeps the query bounded (PostgREST max_rows).
      .limit(CALENDAR_MAX_BOOKINGS)
      .overrideTypes<BookingRow[], { merge: false }>(),
  ]);
  for (const r of [staffRes, servicesRes, bookingsRes]) if (r.error) throw r.error;
  if ((bookingsRes.data?.length ?? 0) >= CALENDAR_MAX_BOOKINGS) {
    console.error(`calendar: booking limit ${CALENDAR_MAX_BOOKINGS} reached for shop ${shop.id}`);
  }

  const allStaff = staffRes.data ?? [];
  // An unknown staff id in the URL (other shop, deleted) means "all staff".
  if (query.staffId && !allStaff.some((s) => s.id === query.staffId)) delete query.staffId;

  const bookingRows = (bookingsRes.data ?? []).filter(
    (b) => !query.staffId || b.staff_id === query.staffId,
  );
  const withBookings = new Set(bookingRows.map((b) => b.staff_id));
  const shown = allStaff
    .filter((s) => (query.staffId ? s.id === query.staffId : s.active || withBookings.has(s.id)))
    .sort(byOrderThenName);
  const shownIds = shown.map((s) => s.id);

  const [hoursRes, timeOffRes] = shownIds.length
    ? await Promise.all([
        db
          .from("working_hours")
          .select("staff_id, weekday, start_time, end_time")
          .eq("shop_id", shop.id)
          .in("staff_id", shownIds)
          .overrideTypes<
            { staff_id: string; weekday: number; start_time: string; end_time: string }[],
            { merge: false }
          >(),
        db
          .from("time_off")
          .select("id, staff_id, start_at, end_at, reason")
          .eq("shop_id", shop.id)
          .in("staff_id", shownIds)
          .lt("start_at", to.toISOString())
          .gt("end_at", from.toISOString())
          .order("start_at", { ascending: true })
          .overrideTypes<
            {
              id: string;
              staff_id: string;
              start_at: string;
              end_at: string;
              reason: string | null;
            }[],
            { merge: false }
          >(),
      ])
    : [null, null];
  if (hoursRes?.error) throw hoursRes.error;
  if (timeOffRes?.error) throw timeOffRes.error;

  const serviceNames = new Map(
    (servicesRes.data ?? []).map((s) => [s.id as string, s.name as string]),
  );

  const staff: CalendarStaff[] = shown.map((s) => ({
    id: s.id,
    name: s.name,
    photoUrl: s.photo_url,
    active: s.active,
    hours: expandWorkingHours(
      dates,
      (hoursRes?.data ?? [])
        .filter((h) => h.staff_id === s.id)
        .map((h) => ({
          weekday: h.weekday,
          startMin: pgTimeToMinutes(h.start_time),
          endMin: pgTimeToMinutes(h.end_time),
        })),
    ),
    timeOff: (timeOffRes?.data ?? [])
      .filter((t) => t.staff_id === s.id)
      .map((t) => ({ id: t.id, startAt: t.start_at, endAt: t.end_at, reason: t.reason })),
  }));

  const bookings: CalendarBooking[] = bookingRows.map((b) => ({
    id: b.id,
    staffId: b.staff_id,
    serviceId: b.service_id,
    serviceName: serviceNames.get(b.service_id) ?? "",
    customerName: b.customer_name,
    customerPhone: b.customer_phone,
    startAt: b.start_at,
    endAt: b.end_at,
    priceGel: Number(b.price_gel),
    status: b.status,
    source: b.source,
  }));

  return { query, dates, today, staff, bookings };
}

/**
 * Options for the manual booking form: active staff (with the active services
 * each one performs) and active services, by sort order.
 */
export async function getManualBookingOptions(): Promise<ManualBookingOptions> {
  const { shop } = await requireOwner();
  const db = await userDb();
  const [staffRes, servicesRes, linksRes] = await Promise.all([
    db
      .from("staff")
      .select("id, name, sort_order")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .overrideTypes<{ id: string; name: string; sort_order: number }[], { merge: false }>(),
    db
      .from("services")
      .select("id, name, duration_min, price_gel, sort_order")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .overrideTypes<
        {
          id: string;
          name: string;
          duration_min: number;
          price_gel: number | string;
          sort_order: number;
        }[],
        { merge: false }
      >(),
    db
      .from("staff_services")
      .select("staff_id, service_id")
      .eq("shop_id", shop.id)
      .overrideTypes<{ staff_id: string; service_id: string }[], { merge: false }>(),
  ]);
  for (const r of [staffRes, servicesRes, linksRes]) if (r.error) throw r.error;

  const services = (servicesRes.data ?? []).sort(byOrderThenName);
  const activeServiceIds = new Set(services.map((s) => s.id));
  const serviceIdsByStaff = new Map<string, string[]>();
  for (const l of linksRes.data ?? []) {
    if (!activeServiceIds.has(l.service_id)) continue;
    serviceIdsByStaff.set(l.staff_id, [...(serviceIdsByStaff.get(l.staff_id) ?? []), l.service_id]);
  }
  const order = new Map(services.map((s, i) => [s.id, i]));

  return {
    staff: (staffRes.data ?? []).sort(byOrderThenName).map((s) => ({
      id: s.id,
      name: s.name,
      serviceIds: (serviceIdsByStaff.get(s.id) ?? []).sort(
        (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
      ),
    })),
    services: services.map((s) => ({
      id: s.id,
      name: s.name,
      durationMin: s.duration_min,
      priceGel: Number(s.price_gel),
    })),
  };
}
