import { describe, expect, it } from "vitest";
import { checkSlot, computeAvailability, rankStaffForAny } from "./engine";
import { localToUtcMs, timeToMinutes } from "./time";
import type { AvailabilityData, EngineInterval } from "./types";

const TZ = "Asia/Tbilisi";
// 2026-12-07 is a Monday (weekday 1).
const MON = "2026-12-07";
const TUE = "2026-12-08";
const SUN = "2026-12-13";

/** Local Tbilisi wall-clock → UTC Date. */
const at = (date: string, time: string) => new Date(localToUtcMs(date, timeToMinutes(time), TZ));
const range = (staffId: string, weekday: number, from: string, to: string) => ({
  staffId,
  weekday,
  startMin: timeToMinutes(from),
  endMin: timeToMinutes(to),
});
const busy = (staffId: string, date: string, from: string, to: string): EngineInterval => ({
  staffId,
  start: at(date, from),
  end: at(date, to),
});

// Monday 08:00 in Tbilisi: before anyone starts work.
const NOW = at(MON, "08:00");

function fixture(overrides: Partial<AvailabilityData> = {}): AvailabilityData {
  return {
    settings: { slotStep: 15, minNoticeMin: 60, maxDaysAhead: 14, bufferMin: 0 },
    services: [
      { id: "cut", durationMin: 30, sortOrder: 1 },
      { id: "beard", durationMin: 20, sortOrder: 2 },
      { id: "combo", durationMin: 50, sortOrder: 3 },
    ],
    staff: [
      { id: "ana", sortOrder: 1, serviceIds: ["cut", "beard"] },
      { id: "beka", sortOrder: 2, serviceIds: ["cut", "combo"] },
    ],
    workingHours: [
      // ana: Mon–Sat, split shift
      ...[1, 2, 3, 4, 5, 6].flatMap((d) => [
        range("ana", d, "10:00", "14:00"),
        range("ana", d, "15:00", "20:00"),
      ]),
      // beka: Mon–Sat 11–21
      ...[1, 2, 3, 4, 5, 6].map((d) => range("beka", d, "11:00", "21:00")),
    ],
    timeOff: [],
    bookings: [],
    ...overrides,
  };
}

const slotsFor = (
  data: AvailabilityData,
  q: Parameters<typeof computeAvailability>[1],
  now = NOW,
) => computeAvailability(data, q, now, TZ).slots;
const avail = (list: { id: string; available: boolean }[]) =>
  list.filter((x) => x.available).map((x) => x.id);

describe("working hours", () => {
  it("stops offering a service when it would run past the end of the day", () => {
    const slots = slotsFor(fixture(), { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots.at(-1)).toBe("19:30");
    expect(slots).not.toContain("19:45");
  });

  it("respects a break between two working ranges on the same day", () => {
    const slots = slotsFor(fixture(), { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots).toContain("13:30");
    expect(slots).not.toContain("13:45"); // would end 14:15, inside the break
    expect(slots).not.toContain("14:00");
    expect(slots).not.toContain("14:45");
    expect(slots).toContain("15:00");
    expect(slots[0]).toBe("10:00");
  });

  it("merges touching ranges so a booking can span them", () => {
    const data = fixture({
      workingHours: [range("ana", 1, "10:00", "12:00"), range("ana", 1, "12:00", "14:00")],
    });
    expect(slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" })).toContain("11:45");
  });

  it("has no slots on a day without working hours", () => {
    const r = computeAvailability(fixture(), { date: SUN }, NOW, TZ);
    expect(r.slots).toEqual([]);
    expect(r.dates.find((d) => d.date === SUN)?.available).toBe(false);
    expect(r.dates.find((d) => d.date === MON)?.available).toBe(true);
  });
});

describe("bookings and time off", () => {
  it("blocks slots that overlap an existing booking, allows back-to-back", () => {
    const data = fixture({ bookings: [busy("ana", MON, "10:00", "10:30")] });
    const slots = slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots).not.toContain("10:00");
    expect(slots).not.toContain("10:15");
    expect(slots).toContain("10:30");
  });

  it("blocks a slot whose service would run into the next booking", () => {
    const data = fixture({ bookings: [busy("ana", MON, "11:00", "11:30")] });
    const slots = slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots).toContain("10:30"); // 10:30–11:00
    expect(slots).not.toContain("10:45"); // 10:45–11:15 overlaps
  });

  it("applies the buffer around existing bookings", () => {
    const data = fixture({
      settings: { slotStep: 15, minNoticeMin: 60, maxDaysAhead: 14, bufferMin: 10 },
      bookings: [busy("ana", MON, "10:00", "10:30")],
    });
    const slots = slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots).not.toContain("10:30"); // needs 10:40
    expect(slots).toContain("10:45");
  });

  it("blocks time off (partial day and full day)", () => {
    const data = fixture({
      timeOff: [busy("ana", MON, "16:00", "18:00"), busy("ana", TUE, "00:00", "23:59")],
    });
    const mon = slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" });
    expect(mon).toContain("15:30");
    expect(mon).not.toContain("15:45");
    expect(mon).not.toContain("17:45");
    expect(mon).toContain("18:00");
    expect(slotsFor(data, { date: TUE, staffId: "ana" })).toEqual([]);
  });
});

describe("services that don't fit", () => {
  it("shows a time but hides services longer than the free gap", () => {
    // beka starts 11:00; next booking 11:45 → 45 free minutes.
    const data = fixture({ bookings: [busy("beka", MON, "11:45", "13:00")] });
    const r = computeAvailability(data, { date: MON, time: "11:00", staffId: "beka" }, NOW, TZ);
    expect(avail(r.services)).toEqual(["cut"]); // combo (50) doesn't fit, beard not offered
  });

  it("never offers a service the staff member doesn't perform", () => {
    const r = computeAvailability(fixture(), { serviceId: "beard" }, NOW, TZ);
    expect(avail(r.staff)).toEqual(["ana"]);
  });
});

describe("booking window", () => {
  it("enforces the minimum notice", () => {
    const now = at(MON, "10:20"); // + 60 min → earliest 11:20
    const slots = slotsFor(fixture(), { date: MON, staffId: "ana", serviceId: "cut" }, now);
    expect(slots[0]).toBe("11:30");
    expect(
      checkSlot(fixture(), { staffId: "ana", serviceId: "cut", start: at(MON, "11:15") }, now, TZ),
    ).toEqual({ ok: false, reason: "too_soon" });
  });

  it("enforces max days ahead", () => {
    const data = fixture({
      settings: { slotStep: 15, minNoticeMin: 60, maxDaysAhead: 3, bufferMin: 0 },
    });
    const r = computeAvailability(data, {}, NOW, TZ);
    expect(r.dates.map((d) => d.date)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(slotsFor(data, { date: "2026-12-10" })).toEqual([]);
    expect(
      checkSlot(
        data,
        { staffId: "ana", serviceId: "cut", start: at("2026-12-10", "10:00") },
        NOW,
        TZ,
      ),
    ).toEqual({ ok: false, reason: "too_far" });
  });

  it("uses the slot step and rejects off-grid times", () => {
    const data = fixture({
      settings: { slotStep: 30, minNoticeMin: 60, maxDaysAhead: 14, bufferMin: 0 },
    });
    const slots = slotsFor(data, { date: MON, staffId: "ana", serviceId: "cut" });
    expect(slots.slice(0, 3)).toEqual(["10:00", "10:30", "11:00"]);
    expect(
      checkSlot(data, { staffId: "ana", serviceId: "cut", start: at(MON, "10:15") }, NOW, TZ),
    ).toEqual({ ok: false, reason: "not_on_slot" });
  });
});

describe("path 3: date & time before service", () => {
  it("shows a slot when the staff member's shortest service fits", () => {
    // ana is free only 10:30–10:50 in the morning: 20 min, enough for beard only.
    const data = fixture({
      bookings: [busy("ana", MON, "10:00", "10:30"), busy("ana", MON, "10:50", "14:00")],
    });
    expect(slotsFor(data, { date: MON })).toContain("10:30");

    const atTime = computeAvailability(data, { date: MON, time: "10:30" }, NOW, TZ);
    expect(avail(atTime.staff)).toEqual(["ana"]); // beka starts at 11:00

    const withStaff = computeAvailability(
      data,
      { date: MON, time: "10:30", staffId: "ana" },
      NOW,
      TZ,
    );
    expect(avail(withStaff.services)).toEqual(["beard"]);
  });

  it("does not show a slot when even the shortest service doesn't fit", () => {
    // 15-minute gap; ana's shortest service is 20 min.
    const data = fixture({
      bookings: [busy("ana", MON, "10:00", "10:30"), busy("ana", MON, "10:45", "14:00")],
    });
    expect(slotsFor(data, { date: MON, staffId: "ana" })).not.toContain("10:30");
  });
});

describe("filters narrow each other (no dead ends)", () => {
  it("by professional: service list only has what they do", () => {
    const r = computeAvailability(fixture(), { staffId: "beka" }, NOW, TZ);
    expect(avail(r.services)).toEqual(["cut", "combo"]);
  });

  it("by service: only staff who perform it and have a slot", () => {
    const data = fixture({ timeOff: [busy("beka", MON, "00:00", "23:59")] });
    const r = computeAvailability(data, { serviceId: "combo", date: MON }, NOW, TZ);
    expect(avail(r.staff)).toEqual([]);
    expect(r.slots).toEqual([]);
    expect(r.dates.find((d) => d.date === MON)?.available).toBe(false);
    expect(r.dates.find((d) => d.date === TUE)?.available).toBe(true);
  });

  it("every returned slot can actually be booked with some staff member", () => {
    const data = fixture({
      bookings: [busy("ana", MON, "12:00", "12:30"), busy("beka", MON, "12:15", "13:00")],
    });
    const { slots } = computeAvailability(data, { date: MON, serviceId: "cut" }, NOW, TZ);
    for (const time of slots) {
      const staff = rankStaffForAny(data, { serviceId: "cut", date: MON, time }, NOW, TZ);
      expect(staff.length, time).toBeGreaterThan(0);
      expect(
        checkSlot(data, { staffId: staff[0], serviceId: "cut", start: at(MON, time) }, NOW, TZ),
      ).toEqual({ ok: true });
    }
  });

  it("returns nothing for unknown ids or invalid input", () => {
    const r = computeAvailability(fixture(), { staffId: "nobody", date: MON }, NOW, TZ);
    expect(avail(r.services)).toEqual([]);
    expect(r.slots).toEqual([]);
    expect(computeAvailability(fixture(), { date: "2026-02-30" }, NOW, TZ).slots).toEqual([]);
    expect(
      avail(computeAvailability(fixture(), { date: MON, time: "10:07" }, NOW, TZ).staff),
    ).toEqual([]);
  });
});

describe("any professional", () => {
  it("picks the free staff member with the fewest bookings that day", () => {
    const data = fixture({
      bookings: [
        busy("ana", MON, "10:00", "10:30"),
        busy("ana", MON, "11:00", "11:30"),
        busy("beka", MON, "12:00", "12:30"),
        busy("beka", TUE, "12:00", "12:30"), // other day, doesn't count
        busy("beka", TUE, "13:00", "13:30"),
      ],
    });
    expect(rankStaffForAny(data, { serviceId: "cut", date: MON, time: "15:00" }, NOW, TZ)).toEqual([
      "beka",
      "ana",
    ]);
  });

  it("breaks ties by sort order", () => {
    expect(
      rankStaffForAny(fixture(), { serviceId: "cut", date: MON, time: "15:00" }, NOW, TZ),
    ).toEqual(["ana", "beka"]);
  });

  it("only considers staff who are free and perform the service", () => {
    const data = fixture({ bookings: [busy("ana", MON, "15:00", "16:00")] });
    expect(rankStaffForAny(data, { serviceId: "cut", date: MON, time: "15:00" }, NOW, TZ)).toEqual([
      "beka",
    ]);
    expect(
      rankStaffForAny(data, { serviceId: "beard", date: MON, time: "15:00" }, NOW, TZ),
    ).toEqual([]);
  });
});

describe("time zone", () => {
  it("works in Tbilisi local time and stores UTC", () => {
    // Tbilisi is UTC+4: 10:00 local = 06:00Z.
    expect(at(MON, "10:00").toISOString()).toBe("2026-12-07T06:00:00.000Z");
    expect(
      checkSlot(
        fixture(),
        { staffId: "ana", serviceId: "cut", start: new Date("2026-12-07T06:00:00Z") },
        NOW,
        TZ,
      ),
    ).toEqual({ ok: true });
  });

  it("starts the window on the local date, not the UTC date", () => {
    // 22:30Z on Dec 6 is already 02:30 on Dec 7 in Tbilisi.
    const now = new Date("2026-12-06T22:30:00Z");
    const r = computeAvailability(fixture(), {}, now, TZ);
    expect(r.dates[0].date).toBe(MON);
  });
});
