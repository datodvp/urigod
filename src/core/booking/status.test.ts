import { describe, expect, it } from "vitest";
import { BOOKING_STATUSES, allowedTransitions, canTransition, isBookingStatus } from "./status";

describe("booking status transitions", () => {
  it("lets a booked appointment be marked done, no-show or cancelled", () => {
    expect(canTransition("booked", "done")).toBe(true);
    expect(canTransition("booked", "no_show")).toBe(true);
    expect(canTransition("booked", "cancelled")).toBe(true);
    expect(allowedTransitions("booked")).toEqual(["done", "no_show", "cancelled"]);
  });

  it("lets done and no-show be undone back to booked only", () => {
    expect(canTransition("done", "booked")).toBe(true);
    expect(canTransition("no_show", "booked")).toBe(true);
    expect(allowedTransitions("done")).toEqual(["booked"]);
    expect(allowedTransitions("no_show")).toEqual(["booked"]);
  });

  it("does not jump between done, no-show and cancelled directly", () => {
    expect(canTransition("done", "no_show")).toBe(false);
    expect(canTransition("no_show", "done")).toBe(false);
    expect(canTransition("done", "cancelled")).toBe(false);
    expect(canTransition("no_show", "cancelled")).toBe(false);
  });

  it("treats cancelled as final", () => {
    expect(allowedTransitions("cancelled")).toEqual([]);
    for (const to of BOOKING_STATUSES) expect(canTransition("cancelled", to)).toBe(false);
  });

  it("rejects a no-op transition to the same status", () => {
    for (const s of BOOKING_STATUSES) expect(canTransition(s, s)).toBe(false);
  });

  it("recognises status strings", () => {
    expect(isBookingStatus("booked")).toBe(true);
    expect(isBookingStatus("no_show")).toBe(true);
    expect(isBookingStatus("deleted")).toBe(false);
    expect(isBookingStatus("")).toBe(false);
  });
});
