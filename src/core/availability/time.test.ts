import { describe, expect, it } from "vitest";
import {
  addDays,
  bookingWindow,
  isLocalDate,
  isLocalTime,
  localDateOf,
  localMinutesOf,
  localToUtcMs,
  minutesToTime,
  timeToMinutes,
  weekdayOf,
} from "./time";

describe("time helpers", () => {
  it("validates local dates and times", () => {
    expect(isLocalDate("2026-12-07")).toBe(true);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("7.12.2026")).toBe(false);
    expect(isLocalTime("09:45")).toBe(true);
    expect(isLocalTime("24:00")).toBe(false);
    expect(isLocalTime("9:45")).toBe(false);
  });

  it("converts between minutes and HH:mm", () => {
    expect(timeToMinutes("13:45")).toBe(825);
    expect(minutesToTime(825)).toBe("13:45");
  });

  it("does calendar arithmetic across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(weekdayOf("2026-12-07")).toBe(1);
    expect(weekdayOf("2026-12-13")).toBe(0);
  });

  it("converts Tbilisi wall-clock to UTC and back", () => {
    const ms = localToUtcMs("2026-12-07", 600, "Asia/Tbilisi");
    expect(new Date(ms).toISOString()).toBe("2026-12-07T06:00:00.000Z");
    expect(localDateOf(ms, "Asia/Tbilisi")).toBe("2026-12-07");
    expect(localMinutesOf(ms, "Asia/Tbilisi")).toBe(600);
    // End of day (24:00) rolls into the next day.
    expect(new Date(localToUtcMs("2026-12-07", 1440, "Asia/Tbilisi")).toISOString()).toBe(
      "2026-12-07T20:00:00.000Z",
    );
  });

  describe("bookingWindow", () => {
    it("starts today in Tbilisi and has max_days_ahead days", () => {
      const now = new Date("2026-12-07T08:00:00Z"); // 12:00 in Tbilisi
      expect(bookingWindow(now, 3, "Asia/Tbilisi")).toEqual([
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
      ]);
    });

    it("uses the Tbilisi date, not the UTC date, around midnight", () => {
      // 23:30 UTC on Dec 6 is already 03:30 on Dec 7 in Tbilisi (UTC+4).
      expect(bookingWindow(new Date("2026-12-06T23:30:00Z"), 1, "Asia/Tbilisi")).toEqual([
        "2026-12-07",
      ]);
      // 19:59 UTC is 23:59 local: still Dec 7.
      expect(bookingWindow(new Date("2026-12-07T19:59:00Z"), 1, "Asia/Tbilisi")).toEqual([
        "2026-12-07",
      ]);
    });

    it("crosses month and year ends", () => {
      expect(bookingWindow(new Date("2026-12-30T10:00:00Z"), 4, "Asia/Tbilisi")).toEqual([
        "2026-12-30",
        "2026-12-31",
        "2027-01-01",
        "2027-01-02",
      ]);
    });

    it("is empty for a non-positive length", () => {
      expect(bookingWindow(new Date("2026-12-07T08:00:00Z"), 0, "Asia/Tbilisi")).toEqual([]);
    });
  });
});
