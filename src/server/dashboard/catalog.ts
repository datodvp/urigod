import "server-only";
import { z } from "zod";
import type {
  ServiceItem,
  SettingsPageData,
  StaffDetail,
  StaffListItem,
} from "@/lib/dashboard-contract";
import { shopSettingsSchema } from "@/lib/shop-settings";
import { userDb } from "../db/server";
import { requireOwner } from "./owner";
import { pgTimeToLocal } from "./pg-time";

/*
 * Page loaders for services, staff and settings. Every query runs with the
 * owner's RLS session AND is filtered by the owner's shop id.
 */

interface ServiceRow {
  id: string;
  name: string;
  price_gel: number | string;
  duration_min: number;
  sort_order: number;
  active: boolean;
}

interface StaffRow {
  id: string;
  name: string;
  photo_url: string | null;
  sort_order: number;
  active: boolean;
}

const byOrderThenName = (
  a: { sort_order: number; name: string },
  b: { sort_order: number; name: string },
) => a.sort_order - b.sort_order || a.name.localeCompare(b.name);

const toStaffItem = (s: StaffRow): StaffListItem => ({
  id: s.id,
  name: s.name,
  photoUrl: s.photo_url,
  sortOrder: s.sort_order,
  active: s.active,
});

/** All services of the shop, active and inactive, by sort order. */
export async function listServices(): Promise<ServiceItem[]> {
  const { shop } = await requireOwner();
  const db = await userDb();
  const { data, error } = await db
    .from("services")
    .select("id, name, price_gel, duration_min, sort_order, active")
    .eq("shop_id", shop.id)
    .overrideTypes<ServiceRow[], { merge: false }>();
  if (error) throw error;
  return (data ?? []).sort(byOrderThenName).map((s) => ({
    id: s.id,
    name: s.name,
    priceGel: Number(s.price_gel),
    durationMin: s.duration_min,
    sortOrder: s.sort_order,
    active: s.active,
  }));
}

/** All staff of the shop, active and inactive, by sort order. */
export async function listStaff(): Promise<StaffListItem[]> {
  const { shop } = await requireOwner();
  const db = await userDb();
  const { data, error } = await db
    .from("staff")
    .select("id, name, photo_url, sort_order, active")
    .eq("shop_id", shop.id)
    .overrideTypes<StaffRow[], { merge: false }>();
  if (error) throw error;
  return (data ?? []).sort(byOrderThenName).map(toStaffItem);
}

/** Staff edit page; null when the id is malformed or not in the owner's shop (→ notFound). */
export async function getStaffDetail(
  staffId: string,
  now: Date = new Date(),
): Promise<StaffDetail | null> {
  if (!z.uuid().safeParse(staffId).success) return null;
  const { shop } = await requireOwner();
  const db = await userDb();

  const { data: staff, error } = await db
    .from("staff")
    .select("id, name, photo_url, sort_order, active")
    .eq("shop_id", shop.id)
    .eq("id", staffId)
    .maybeSingle<StaffRow>();
  if (error) throw error;
  if (!staff) return null;

  const [linksRes, hoursRes, timeOffRes, servicesRes] = await Promise.all([
    db
      .from("staff_services")
      .select("service_id")
      .eq("shop_id", shop.id)
      .eq("staff_id", staffId)
      .overrideTypes<{ service_id: string }[], { merge: false }>(),
    db
      .from("working_hours")
      .select("weekday, start_time, end_time")
      .eq("shop_id", shop.id)
      .eq("staff_id", staffId)
      .order("weekday")
      .order("start_time")
      .overrideTypes<
        { weekday: number; start_time: string; end_time: string }[],
        { merge: false }
      >(),
    db
      .from("time_off")
      .select("id, start_at, end_at, reason")
      .eq("shop_id", shop.id)
      .eq("staff_id", staffId)
      .gt("end_at", now.toISOString())
      .order("start_at")
      .overrideTypes<
        { id: string; start_at: string; end_at: string; reason: string | null }[],
        { merge: false }
      >(),
    db
      .from("services")
      .select("id, name, sort_order, active")
      .eq("shop_id", shop.id)
      .overrideTypes<
        { id: string; name: string; sort_order: number; active: boolean }[],
        { merge: false }
      >(),
  ]);
  for (const r of [linksRes, hoursRes, timeOffRes, servicesRes]) if (r.error) throw r.error;

  return {
    ...toStaffItem(staff),
    serviceIds: (linksRes.data ?? []).map((l) => l.service_id),
    hours: (hoursRes.data ?? []).map((h) => ({
      weekday: h.weekday,
      start: pgTimeToLocal(h.start_time),
      end: pgTimeToLocal(h.end_time),
    })),
    timeOff: (timeOffRes.data ?? []).map((t) => ({
      id: t.id,
      startAt: t.start_at,
      endAt: t.end_at,
      reason: t.reason,
    })),
    allServices: (servicesRes.data ?? [])
      .sort(byOrderThenName)
      .map((s) => ({ id: s.id, name: s.name, active: s.active })),
  };
}

/** Settings page: profile + booking settings of the owner's shop. */
export async function getShopSettingsPage(): Promise<SettingsPageData> {
  const { shop } = await requireOwner();
  const db = await userDb();
  const { data, error } = await db
    .from("shops")
    .select("name, address, phone, logo_url, settings")
    .eq("id", shop.id)
    .single<{
      name: string;
      address: string | null;
      phone: string | null;
      logo_url: string | null;
      settings: unknown;
    }>();
  if (error) throw error;
  return {
    profile: { name: data.name, address: data.address, phone: data.phone, logoUrl: data.logo_url },
    settings: shopSettingsSchema.parse(data.settings),
  };
}
