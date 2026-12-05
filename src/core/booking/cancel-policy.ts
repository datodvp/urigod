/**
 * When a customer may cancel online. Pure: `now` is passed in.
 *
 * Mirrors public.cancel_booking_by_token(), which is the authority; this is
 * only used to render the cancel page.
 */

export type BookingStatus = "booked" | "done" | "cancelled" | "no_show";

export interface CancelPolicyInput {
  status: BookingStatus;
  startAt: Date;
  /** Shop setting `cancel_cutoff_min`. */
  cutoffMin: number;
}

export interface CancelPolicy {
  canCancel: boolean;
  /** Instant after which cancelling online is no longer possible. */
  deadline: Date;
}

export function cancelPolicy(input: CancelPolicyInput, now: Date): CancelPolicy {
  const deadline = new Date(input.startAt.getTime() - input.cutoffMin * 60_000);
  return {
    canCancel: input.status === "booked" && now.getTime() < deadline.getTime(),
    deadline,
  };
}
