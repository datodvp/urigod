import "server-only";
import type { CreateBookingActionResult } from "@/lib/booking-contract";
import type { BookingError } from "./bookings";

/** Error messages public.create_booking raises (P0001) that we map 1:1. */
const DB_BOOKING_ERRORS: ReadonlySet<string> = new Set<BookingError>([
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
  "too_many_bookings",
]);

/** A known create_booking error (by its message), or null for anything unexpected. */
export function dbBookingError(error: { message?: string | null }): BookingError | null {
  const message = error.message ?? "";
  return DB_BOOKING_ERRORS.has(message) ? (message as BookingError) : null;
}

export type ActionBookingError = Extract<CreateBookingActionResult, { ok: false }>["error"];

/**
 * Internal booking errors → the smaller set the customer UI understands.
 * Anything that means "this exact slot can't be booked" becomes
 * slot_unavailable so the UI just asks for another time.
 */
export function toActionBookingError(error: BookingError): ActionBookingError {
  switch (error) {
    case "invalid_input":
    case "shop_unavailable":
    case "slot_taken":
    case "too_soon":
    case "too_far":
    case "slot_unavailable":
    case "too_many_bookings":
      return error;
    case "not_on_slot":
    case "outside_working_hours":
    case "staff_time_off":
    case "service_not_offered":
    case "service_unavailable":
    case "staff_unavailable":
    case "unknown_staff":
    case "unknown_service":
      return "slot_unavailable";
    case "customer_required":
    case "forbidden":
      return "unknown";
  }
}
