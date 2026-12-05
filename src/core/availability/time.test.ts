import { describe, expect, it } from "vitest";
import {
  addDays,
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
});
