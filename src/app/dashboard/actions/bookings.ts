"use server";

import type {
  ActionResult,
  ManualBookingError,
  ManualBookingInput,
  SetBookingStatusInput,
} from "@/lib/dashboard-contract";
import { createManualBooking, setBookingStatus } from "@/server/dashboard/bookings";

/*
 * Booking Server Actions for the owner dashboard. Contract:
 * src/lib/dashboard-contract.ts. Logic: src/server/dashboard/bookings.ts.
 */

export async function setBookingStatusAction(
  input: SetBookingStatusInput,
): Promise<ActionResult<void, "invalid_transition" | "slot_taken">> {
  return setBookingStatus(input);
}

export async function createManualBookingAction(
  input: ManualBookingInput,
): Promise<ActionResult<{ id: string }, ManualBookingError>> {
  return createManualBooking(input);
}
