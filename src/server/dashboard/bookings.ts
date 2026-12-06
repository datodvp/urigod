import "server-only";
import { DEFAULT_TIMEZONE, localToUtcMs, timeToMinutes } from "@/core/availability";
import { canTransition, type BookingStatus } from "@/core/booking/status";
import type { ActionResult, ManualBookingError } from "@/lib/dashboard-contract";
import { normalizeGeorgianMobile } from "@/lib/phone";
import { userDb } from "../db/server";
import { rateLimitAllows } from "../rate-limit";
import { manualBookingRules } from "../rate-limit-rules";
import { fail, ownerAction } from "./action";
import { businessError, isExclusionViolation, logActionError } from "./db-errors";
import { manualBookingInput, setBookingStatusInput } from "./schemas";

/**
 * Owner changes a booking's status (see src/core/booking/status.ts).
 * Optimistic: the update only applies if the status is still the one we
 * checked, so two tabs can't apply conflicting transitions. The DB trigger
 * (P0001 'invalid_transition') enforces the same graph.
 */
export function setBookingStatus(
  raw: unknown,
  now: Date = new Date(),
): Promise<ActionResult<void, "invalid_transition" | "slot_taken">> {
  return ownerAction("setBookingStatus", setBookingStatusInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    const { data: row, error } = await db
      .from("bookings")
      .select("status")
      .eq("shop_id", shop.id)
      .eq("id", input.bookingId)
      .maybeSingle<{ status: BookingStatus }>();
    if (error) throw error;
    if (!row) return fail("not_found");
    // Same status again (double click, second tab): nothing to do.
    if (row.status === input.status) return { ok: true };
    if (!canTransition(row.status, input.status)) return fail("invalid_transition");

    const { data: updated, error: updateError } = await db
      .from("bookings")
      .update({
        status: input.status,
        cancelled_at: input.status === "cancelled" ? now.toISOString() : null,
      })
      .eq("shop_id", shop.id)
      .eq("id", input.bookingId)
      .eq("status", row.status)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (updateError) {
      if (businessError(updateError, ["invalid_transition"])) return fail("invalid_transition");
      if (isExclusionViolation(updateError)) return fail("slot_taken");
      throw updateError;
    }
    // Changed by someone else between our read and write.
    if (!updated) return fail("invalid_transition");
    return { ok: true };
  });
}

const CREATE_BOOKING_ERRORS = [
  "slot_taken",
  "staff_unavailable",
  "service_unavailable",
  "shop_unavailable",
  "forbidden",
  "too_far",
] as const;

/**
 * Owner adds a booking (walk-in / phone call). Written through
 * public.create_booking(p_source => 'manual') with the owner's session, which
 * checks shop ownership, active staff/service, and overlaps under a per-staff
 * lock. Working hours, notice, grid and buffer are deliberately not enforced
 * for manual bookings, so the engine pre-check used for online bookings
 * (checkSlot) does not apply here; the overlap check in SQL is authoritative.
 */
export function createManualBooking(
  raw: unknown,
): Promise<ActionResult<{ id: string }, ManualBookingError>> {
  return ownerAction("createManualBooking", manualBookingInput, raw, async ({ shop }, input) => {
    let phone: string | null = null;
    if (input.customerPhone) {
      phone = normalizeGeorgianMobile(input.customerPhone);
      if (!phone) return fail("invalid_phone");
    }
    if (!(await rateLimitAllows(manualBookingRules(shop.id)))) return fail("rate_limited");
    const start = new Date(localToUtcMs(input.date, timeToMinutes(input.time), DEFAULT_TIMEZONE));

    const db = await userDb();
    const { data, error } = await db
      .rpc("create_booking", {
        p_shop_id: shop.id,
        p_staff_id: input.staffId,
        p_service_id: input.serviceId,
        p_start_at: start.toISOString(),
        p_source: "manual",
        p_customer_id: null,
        p_customer_name: input.customerName ?? null,
        p_customer_phone: phone,
      })
      .single<{ id: string }>();
    if (error) {
      if (isExclusionViolation(error)) return fail("slot_taken");
      const known = businessError(error, CREATE_BOOKING_ERRORS);
      switch (known) {
        case "slot_taken":
        case "staff_unavailable":
        case "service_unavailable":
        case "too_far":
          return fail(known);
        case "forbidden":
          return fail("unauthorized");
        case "shop_unavailable":
          // The super admin deactivated the shop; no UI state for this yet.
          logActionError("createManualBooking", error);
          return fail("unknown");
        default:
          throw error;
      }
    }
    return { ok: true, data: { id: data.id } };
  });
}
