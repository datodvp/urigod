import { describe, expect, it } from "vitest";
import {
  calendarDates,
  dateRangeInstants,
  expandWorkingHours,
  hasOverlappingRanges,
  mondayOf,
} from "./schedule";

const TZ = "Asia/Tbilisi";

describe("mondayOf / calendarDates", () => {
  it("finds the Monday of a week (weeks start Monday)", () => {
    expect(mondayOf("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(mondayOf("2026-12-10")).toBe("2026-12-07"); // Thursday
    expect(mondayOf("2026-12-13")).toBe("2026-12-07"); // Sunday belongs to the previous Monday
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
  });

  it("returns the single day for the day view", () => {
    expect(calendarDates("day", "2026-12-10")).toEqual(["2026-12-10"]);
  });

  it("returns Monday..Sunday for the week view, across month and year ends", () => {
    expect(calendarDates("week", "2026-12-10")).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(calendarDates("week", "2027-01-01")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });
});

describe("dateRangeInstants", () => {
  it("spans local midnight of the first date to local midnight after the last (UTC+4)", () => {
    const r = dateRangeInstants(["2026-12-10"], TZ);
    expect(r.from.toISOString()).toBe("2026-12-09T20:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-10T20:00:00.000Z");
    const w = dateRangeInstants(calendarDates("week", "2026-12-10"), TZ);
    expect(w.from.toISOString()).toBe("2026-12-06T20:00:00.000Z");
    expect(w.to.toISOString()).toBe("2026-12-13T20:00:00.000Z");
  });

  it("rejects an empty list", () => {
    expect(() => dateRangeInstants([], TZ)).toThrow();
  });
});

describe("expandWorkingHours", () => {
  const ranges = [
    { weekday: 1, startMin: 900, endMin: 1200 }, // Mon 15–20 (listed first on purpose)
    { weekday: 1, startMin: 600, endMin: 840 }, // Mon 10–14 (lunch break between)
    { weekday: 0, startMin: 660, endMin: 1260 }, // Sun 11–21
    { weekday: 3, startMin: 0, endMin: 1440 }, // Wed whole day
  ];

  it("emits each range on every matching date, sorted by date then start", () => {
    expect(expandWorkingHours(calendarDates("week", "2026-12-10"), ranges)).toEqual([
      { date: "2026-12-07", start: "10:00", end: "14:00" },
      { date: "2026-12-07", start: "15:00", end: "20:00" },
      { date: "2026-12-09", start: "00:00", end: "24:00" },
      { date: "2026-12-13", start: "11:00", end: "21:00" },
    ]);
  });

  it("is empty on a day without hours", () => {
    expect(expandWorkingHours(["2026-12-08"], ranges)).toEqual([]);
  });
});

describe("hasOverlappingRanges", () => {
  it("allows separate ranges with a gap, and ranges on different weekdays", () => {
    expect(
      hasOverlappingRanges([
        { weekday: 1, startMin: 600, endMin: 840 },
        { weekday: 1, startMin: 900, endMin: 1200 },
        { weekday: 2, startMin: 600, endMin: 840 },
        { weekday: 3, startMin: 700, endMin: 900 },
        { weekday: 3, startMin: 901, endMin: 1000 },
      ]),
    ).toBe(false);
  });

  it("rejects overlapping ranges on the same weekday, in any order", () => {
    expect(
      hasOverlappingRanges([
        { weekday: 1, startMin: 900, endMin: 1200 },
        { weekday: 1, startMin: 600, endMin: 960 },
      ]),
    ).toBe(true);
  });

  it("rejects touching ranges (10–14 + 14–20 must be entered as 10–20)", () => {
    expect(
      hasOverlappingRanges([
        { weekday: 5, startMin: 600, endMin: 840 },
        { weekday: 5, startMin: 840, endMin: 1200 },
      ]),
    ).toBe(true);
  });

  it("rejects a range contained in another and exact duplicates", () => {
    expect(
      hasOverlappingRanges([
        { weekday: 0, startMin: 600, endMin: 1200 },
        { weekday: 0, startMin: 700, endMin: 800 },
      ]),
    ).toBe(true);
    expect(
      hasOverlappingRanges([
        { weekday: 0, startMin: 600, endMin: 700 },
        { weekday: 0, startMin: 600, endMin: 700 },
      ]),
    ).toBe(true);
  });

  it("is false for no ranges", () => {
    expect(hasOverlappingRanges([])).toBe(false);
  });
});
