import "server-only";
import { cancelPolicy, type BookingStatus } from "@/core/booking/cancel-policy";
import type { CancelPageBooking, CancelResult } from "@/lib/booking-contract";
import { adminDb } from "./db/admin";
import type { PublicShop } from "./shops";
import { isCancelToken } from "./tokens";

interface CancelRow {
  start_at: string;
  end_at: string;
  price_gel: string | number;
  status: BookingStatus;
  services: { name: string } | null;
  staff: { name: string } | null;
}

/**
 * The booking behind a cancel link, only within the shop resolved from the
 * host. Takes the shop (not just its id) because the cutoff is a shop setting.
 */
export async function getBookingByToken(
  shop: Pick<PublicShop, "id" | "settings">,
  token: string,
  now: Date = new Date(),
): Promise<CancelPageBooking | null> {
  if (!isCancelToken(token)) return null;
  const { data, error } = await adminDb()
    .from("bookings")
    .select("start_at, end_at, price_gel, status, services(name), staff(name)")
    .eq("shop_id", shop.id)
    .eq("cancel_token", token)
    .maybeSingle<CancelRow>();
  if (error) throw error;
  if (!data) return null;

  const policy = cancelPolicy(
    {
      status: data.status,
      startAt: new Date(data.start_at),
      cutoffMin: shop.settings.cancel_cutoff_min,
    },
    now,
  );
  return {
    serviceName: data.services?.name ?? "",
    staffName: data.staff?.name ?? "",
    startAt: new Date(data.start_at).toISOString(),
    endAt: new Date(data.end_at).toISOString(),
    priceGel: Number(data.price_gel),
    status: data.status,
    canCancel: policy.canCancel,
    cancelDeadline: policy.deadline.toISOString(),
  };
}

const CANCEL_ERRORS = new Set(["not_found", "already_cancelled", "too_late"]);

/** Cancels through public.cancel_booking_by_token (locks the row, re-checks the cutoff). */
export async function cancelBooking(shopId: string, token: string): Promise<CancelResult> {
  if (!isCancelToken(token)) return { ok: false, error: "not_found" };
  const { error } = await adminDb()
    .rpc("cancel_booking_by_token", { p_shop_id: shopId, p_token: token })
    .single();
  if (!error) return { ok: true };
  if (error.code === "P0001" && CANCEL_ERRORS.has(error.message)) {
    return { ok: false, error: error.message as "not_found" | "already_cancelled" | "too_late" };
  }
  throw error;
}
