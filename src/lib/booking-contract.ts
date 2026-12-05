/**
 * Contract between the customer booking UI (client components) and the
 * Server Actions in src/app/s/[host]/actions.ts. Types only, safe to import
 * from client code.
 *
 * Every action resolves the shop from the request Host header itself; the UI
 * never sends a shop id.
 */
import type { AvailabilityResult, LocalDate, LocalTime } from "@/core/availability/types";

/** Value of `staffId` meaning "any professional" (Georgian: "ნებისმიერი"). */
export const ANY_STAFF = "any" as const;

// ---------------------------------------------------------------------------
// Loaded once by the page (Server Component) and passed to the client flow
// ---------------------------------------------------------------------------

export interface BookingOptions {
  shop: { name: string; slug: string };
  services: { id: string; name: string; priceGel: number; durationMin: number }[];
  staff: { id: string; name: string; photoUrl: string | null; serviceIds: string[] }[];
  /** Bookable local days, first = today ("YYYY-MM-DD"). */
  window: LocalDate[];
  cancelCutoffMin: number;
  reminderBeforeMin: number;
}

/** The customer remembered on this device (180-day cookie), or null. */
export interface CurrentCustomer {
  name: string | null;
  /** E.164, e.g. "+995555123456". */
  phone: string;
}

// ---------------------------------------------------------------------------
// getAvailabilityAction(query) → AvailabilityResult
//   Rejects (throws a generic Error) on invalid input or a server failure;
//   the UI should catch it and offer a retry.
// ---------------------------------------------------------------------------

export interface AvailabilityQueryInput {
  serviceId?: string;
  /** A staff id, or omitted for "any professional". Never send ANY_STAFF here. */
  staffId?: string;
  date?: LocalDate;
  time?: LocalTime;
}
export type { AvailabilityResult };

// ---------------------------------------------------------------------------
// requestOtpAction({ phone }) → RequestOtpResult
//   phone: what the user typed; Georgian mobile in any common format
//   ("555 12 34 56", "+995 555 123 456", "995555123456").
// ---------------------------------------------------------------------------

export interface RequestOtpInput {
  phone: string;
}

export type RequestOtpResult =
  | { ok: true; phone: string; resendAfterSec: number }
  | { ok: false; error: "invalid_phone" | "rate_limited" | "sms_failed" | "unknown" };

// ---------------------------------------------------------------------------
// verifyOtpAction({ phone, code, name }) → VerifyOtpResult
//   On success the server sets the device cookie and upserts the customer.
// ---------------------------------------------------------------------------

export interface VerifyOtpInput {
  /** As typed or as returned by requestOtpAction; normalized again on the server. */
  phone: string;
  /** 4 digits. */
  code: string;
  /** Optional; saved on the customer only when non-empty (max 100 chars). */
  name?: string;
}

export type VerifyOtpResult =
  | { ok: true; customer: CurrentCustomer }
  | {
      ok: false;
      error:
        | "invalid_input"
        | "invalid_code"
        | "expired"
        | "too_many_attempts"
        | "rate_limited"
        | "unknown";
    };

// ---------------------------------------------------------------------------
// createBookingAction({ serviceId, staffId, date, time, name }) → CreateBookingActionResult
//   Requires a verified customer (device cookie). staffId may be ANY_STAFF.
// ---------------------------------------------------------------------------

export interface CreateBookingInput {
  serviceId: string;
  /** A staff id or ANY_STAFF. */
  staffId: string;
  date: LocalDate;
  time: LocalTime;
  /**
   * Optional when the customer already has a name; required (non-empty, max
   * 100 chars) otherwise, else the result is invalid_input. A different name
   * updates the customer.
   */
  name?: string;
}

export interface BookingSummary {
  id: string;
  serviceName: string;
  staffName: string;
  /** ISO UTC instants. */
  startAt: string;
  endAt: string;
  priceGel: number;
  /** Path of the cancel page on this shop's host, e.g. "/c/ab12…". */
  cancelPath: string;
}

export type CreateBookingActionResult =
  | { ok: true; booking: BookingSummary }
  | {
      ok: false;
      error:
        | "not_verified"
        | "invalid_input"
        | "slot_taken"
        | "slot_unavailable"
        | "too_soon"
        | "too_far"
        | "shop_unavailable"
        /** Too many booking attempts by this customer (10 per hour). */
        | "rate_limited"
        /** The customer already has 3 upcoming bookings in this shop. */
        | "too_many_bookings"
        | "unknown";
    };

// ---------------------------------------------------------------------------
// Cancel page /c/[token]
//   getBookingByToken (server-side, for the page) → CancelPageBooking | null
//   cancelBookingAction({ token }) → CancelResult
// ---------------------------------------------------------------------------

export interface CancelPageBooking {
  serviceName: string;
  staffName: string;
  startAt: string;
  endAt: string;
  priceGel: number;
  status: "booked" | "done" | "cancelled" | "no_show";
  /** True while status is booked and now < start - cancel cutoff. */
  canCancel: boolean;
  /** ISO instant after which cancelling online is no longer possible. */
  cancelDeadline: string;
}

export interface CancelBookingInput {
  token: string;
}

export type CancelResult =
  { ok: true } | { ok: false; error: "not_found" | "already_cancelled" | "too_late" | "unknown" };
