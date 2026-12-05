import "server-only";
import { DEFAULT_TIMEZONE, bookingWindow } from "@/core/availability";
import type { BookingOptions } from "@/lib/booking-contract";
import { adminDb } from "./db/admin";
import type { PublicShop } from "./shops";

/** Everything the booking flow needs up front, for the shop resolved from the host. */
export async function getBookingOptions(
  shop: PublicShop,
  now: Date = new Date(),
): Promise<BookingOptions> {
  const db = adminDb();
  const [services, staff, staffServices] = await Promise.all([
    db
      .from("services")
      .select("id, name, price_gel, duration_min")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .order("sort_order")
      .order("name"),
    db
      .from("staff")
      .select("id, name, photo_url")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .order("sort_order")
      .order("name"),
    db.from("staff_services").select("staff_id, service_id").eq("shop_id", shop.id),
  ]);
  for (const r of [services, staff, staffServices]) if (r.error) throw r.error;

  const serviceRows = (services.data ?? []) as {
    id: string;
    name: string;
    price_gel: string | number;
    duration_min: number;
  }[];
  // Keep staff.serviceIds in the services' display order, active services only.
  const serviceOrder = new Map(serviceRows.map((s, i) => [s.id, i]));
  const serviceIdsByStaff = new Map<string, string[]>();
  for (const row of (staffServices.data ?? []) as { staff_id: string; service_id: string }[]) {
    if (!serviceOrder.has(row.service_id)) continue;
    const list = serviceIdsByStaff.get(row.staff_id) ?? [];
    list.push(row.service_id);
    serviceIdsByStaff.set(row.staff_id, list);
  }
  for (const list of serviceIdsByStaff.values()) {
    list.sort((a, b) => serviceOrder.get(a)! - serviceOrder.get(b)!);
  }

  return {
    shop: { name: shop.name, slug: shop.slug },
    services: serviceRows.map((s) => ({
      id: s.id,
      name: s.name,
      priceGel: Number(s.price_gel),
      durationMin: s.duration_min,
    })),
    staff: ((staff.data ?? []) as { id: string; name: string; photo_url: string | null }[]).map(
      (s) => ({
        id: s.id,
        name: s.name,
        photoUrl: s.photo_url,
        serviceIds: serviceIdsByStaff.get(s.id) ?? [],
      }),
    ),
    window: bookingWindow(now, shop.settings.max_days_ahead, DEFAULT_TIMEZONE),
    cancelCutoffMin: shop.settings.cancel_cutoff_min,
    reminderBeforeMin: shop.settings.reminder_before_min,
  };
}
