import { describe, expect, it } from "vitest";
import { dbBookingError, toActionBookingError } from "./booking-errors";
import type { BookingError } from "./bookings";

describe("toActionBookingError", () => {
  it.each<[BookingError, string]>([
    ["invalid_input", "invalid_input"],
    ["shop_unavailable", "shop_unavailable"],
    ["slot_taken", "slot_taken"],
    ["too_soon", "too_soon"],
    ["too_far", "too_far"],
    ["slot_unavailable", "slot_unavailable"],
    ["too_many_bookings", "too_many_bookings"],
    ["not_on_slot", "slot_unavailable"],
    ["outside_working_hours", "slot_unavailable"],
    ["staff_time_off", "slot_unavailable"],
    ["service_not_offered", "slot_unavailable"],
    ["service_unavailable", "slot_unavailable"],
    ["staff_unavailable", "slot_unavailable"],
    ["unknown_staff", "slot_unavailable"],
    ["unknown_service", "slot_unavailable"],
    ["customer_required", "unknown"],
    ["forbidden", "unknown"],
  ])("%s → %s", (input, expected) => {
    expect(toActionBookingError(input)).toBe(expected);
  });
});

describe("dbBookingError", () => {
  it("recognises the errors create_booking raises", () => {
    expect(dbBookingError({ message: "too_many_bookings" })).toBe("too_many_bookings");
    expect(dbBookingError({ message: "slot_taken" })).toBe("slot_taken");
    expect(dbBookingError({ message: "too_soon" })).toBe("too_soon");
  });

  it("returns null for anything else", () => {
    expect(
      dbBookingError({ message: "duplicate key value violates unique constraint" }),
    ).toBeNull();
    expect(dbBookingError({ message: "" })).toBeNull();
    expect(dbBookingError({ message: null })).toBeNull();
    expect(dbBookingError({})).toBeNull();
  });
});
