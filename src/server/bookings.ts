import "server-only";
import { z } from "zod";
import {
  DEFAULT_TIMEZONE,
  checkSlot,
  isLocalDate,
  isLocalTime,
  localToUtcMs,
  rankStaffForAny,
  timeToMinutes,
} from "@/core/availability";
import { adminDb } from "./db/admin";
import { loadAvailabilityData } from "./availability";
import { getActiveShopById } from "./shops";

export const ANY_STAFF = "any";

export const onlineBookingInput = z.object({
  shopId: z.uuid(),
  serviceId: z.uuid(),
  staffId: z.union([z.uuid(), z.literal(ANY_STAFF)]),
  date: z.string().refine(isLocalDate, "invalid date"),
  time: z.string().refine(isLocalTime, "invalid time"),
  /** Must already be verified by OTP / device session (Milestone 3). */
  customerId: z.uuid(),
  customerName: z.string().trim().min(1).max(100),
  customerPhone: z.string().regex(/^\+[1-9][0-9]{7,14}$/),
});
export type OnlineBookingInput = z.infer<typeof onlineBookingInput>;

/** Stable error codes; the UI maps them to localized text. */
export type BookingError =
  | "invalid_input"
  | "shop_unavailable"
  | "service_unavailable"
  | "staff_unavailable"
  | "service_not_offered"
  | "customer_required"
  | "too_soon"
  | "too_far"
  | "not_on_slot"
  | "outside_working_hours"
  | "staff_time_off"
  | "slot_taken"
  | "slot_unavailable"
  | "unknown_staff"
  | "unknown_service"
  | "forbidden";

const DB_ERRORS = new Set<string>([
  "shop_unavailable",
  "service_unavailable",
  "staff_unavailable",
  "service_not_offered",
  "customer_required",
  "too_soon",
  "too_far",
  "not_on_slot",
  "outside_working_hours",
  "staff_time_off",
  "slot_taken",
  "forbidden",
]);

export interface CreatedBooking {
  id: string;
  staffId: string;
  serviceId: string;
  startAt: string;
  endAt: string;
  priceGel: string;
  cancelToken: string;
}

export type CreateBookingResult =
  { ok: true; booking: CreatedBooking } | { ok: false; error: BookingError };

const MAX_ANY_ATTEMPTS = 3;

/**
 * Create a customer's online booking.
 *
 * 1. Re-validate with the pure engine against fresh data (fast, friendly errors).
 * 2. Write through public.create_booking(), which repeats the time-sensitive
 *    checks under a per-staff lock; the exclusion constraint is the last guard.
 * 3. "Any professional": try candidates in preference order; if one was taken
 *    a moment ago by a parallel request, fall through to the next.
 */
export async function createOnlineBooking(
  rawInput: unknown,
  now: Date = new Date(),
): Promise<CreateBookingResult> {
  const parsed = onlineBookingInput.safeParse(rawInput);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const input = parsed.data;

  const shop = await getActiveShopById(input.shopId);
  if (!shop) return { ok: false, error: "shop_unavailable" };

  const data = await loadAvailabilityData(shop, now);
  const start = new Date(localToUtcMs(input.date, timeToMinutes(input.time), DEFAULT_TIMEZONE));

  const candidates =
    input.staffId === ANY_STAFF
      ? rankStaffForAny(
          data,
          { serviceId: input.serviceId, date: input.date, time: input.time },
          now,
        )
      : [input.staffId];
  if (candidates.length === 0) return { ok: false, error: "slot_unavailable" };

  let lastError: BookingError = "slot_unavailable";
  for (const staffId of candidates.slice(0, MAX_ANY_ATTEMPTS)) {
    const check = checkSlot(data, { staffId, serviceId: input.serviceId, start }, now);
    if (!check.ok) {
      lastError = check.reason;
      if (input.staffId === ANY_STAFF) continue;
      return { ok: false, error: check.reason };
    }

    const { data: row, error } = await adminDb()
      .rpc("create_booking", {
        p_shop_id: shop.id,
        p_staff_id: staffId,
        p_service_id: input.serviceId,
        p_start_at: start.toISOString(),
        p_source: "online",
        p_customer_id: input.customerId,
        p_customer_name: input.customerName,
        p_customer_phone: input.customerPhone,
      })
      .single<{
        id: string;
        staff_id: string;
        service_id: string;
        start_at: string;
        end_at: string;
        price_gel: string;
        cancel_token: string;
      }>();

    if (!error && row) {
      return {
        ok: true,
        booking: {
          id: row.id,
          staffId: row.staff_id,
          serviceId: row.service_id,
          startAt: row.start_at,
          endAt: row.end_at,
          priceGel: String(row.price_gel),
          cancelToken: row.cancel_token,
        },
      };
    }

    if (error && DB_ERRORS.has(error.message)) {
      lastError = error.message as BookingError;
      if (lastError === "slot_taken" && input.staffId === ANY_STAFF) continue;
      return { ok: false, error: lastError };
    }
    throw error ?? new Error("create_booking returned no row");
  }

  return { ok: false, error: lastError };
}
