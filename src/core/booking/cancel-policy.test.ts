import { describe, expect, it } from "vitest";
import { cancelPolicy } from "./cancel-policy";

const start = new Date("2026-12-10T10:00:00Z");

describe("cancelPolicy", () => {
  it("allows cancelling a booked appointment before the cutoff", () => {
    const p = cancelPolicy(
      { status: "booked", startAt: start, cutoffMin: 120 },
      new Date("2026-12-10T07:00:00Z"),
    );
    expect(p).toEqual({ canCancel: true, deadline: new Date("2026-12-10T08:00:00Z") });
  });

  it("forbids cancelling at or after the deadline", () => {
    const at = cancelPolicy(
      { status: "booked", startAt: start, cutoffMin: 120 },
      new Date("2026-12-10T08:00:00Z"),
    );
    expect(at.canCancel).toBe(false);
    const after = cancelPolicy(
      { status: "booked", startAt: start, cutoffMin: 120 },
      new Date("2026-12-10T08:00:01Z"),
    );
    expect(after.canCancel).toBe(false);
  });

  it("with a zero cutoff allows cancelling until the start", () => {
    expect(
      cancelPolicy(
        { status: "booked", startAt: start, cutoffMin: 0 },
        new Date("2026-12-10T09:59:59Z"),
      ).canCancel,
    ).toBe(true);
    expect(cancelPolicy({ status: "booked", startAt: start, cutoffMin: 0 }, start).canCancel).toBe(
      false,
    );
  });

  it.each(["cancelled", "done", "no_show"] as const)(
    "never allows cancelling a %s booking",
    (status) => {
      const p = cancelPolicy(
        { status, startAt: start, cutoffMin: 0 },
        new Date("2026-12-01T00:00:00Z"),
      );
      expect(p.canCancel).toBe(false);
    },
  );

  it("computes the deadline across a day boundary in UTC", () => {
    const early = new Date("2026-12-10T05:00:00Z"); // 09:00 Tbilisi
    const p = cancelPolicy(
      { status: "booked", startAt: early, cutoffMin: 24 * 60 },
      new Date("2026-12-09T04:59:00Z"),
    );
    expect(p.deadline.toISOString()).toBe("2026-12-09T05:00:00.000Z");
    expect(p.canCancel).toBe(true);
  });
});
