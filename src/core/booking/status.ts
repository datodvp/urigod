/**
 * Booking status changes the shop owner may make (dashboard). Pure.
 *
 *   booked  → done | no_show | cancelled
 *   done    → booked   (undo)
 *   no_show → booked   (undo)
 *   cancelled is final: re-booking the slot means a new booking, because the
 *   slot may have been given to someone else in the meantime.
 *
 * The DB enforces the same graph with a trigger on public.bookings that raises
 * P0001 'invalid_transition' (migration 20261207000001_dashboard.sql); keep
 * both in sync.
 */
import type { BookingStatus } from "./cancel-policy";

export type { BookingStatus };

export const BOOKING_STATUSES: readonly BookingStatus[] = [
  "booked",
  "done",
  "cancelled",
  "no_show",
];

const TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  booked: ["done", "no_show", "cancelled"],
  done: ["booked"],
  no_show: ["booked"],
  cancelled: [],
};

export function isBookingStatus(value: string): value is BookingStatus {
  return (BOOKING_STATUSES as readonly string[]).includes(value);
}

/** Statuses a booking in `from` may be moved to (never `from` itself). */
export function allowedTransitions(from: BookingStatus): readonly BookingStatus[] {
  return TRANSITIONS[from];
}

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}
