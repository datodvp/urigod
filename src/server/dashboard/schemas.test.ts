import { describe, expect, it } from "vitest";
import {
  addTimeOffInput,
  confirmLinkQuery,
  manualBookingInput,
  parseCalendarQuery,
  saveServiceInput,
  saveShopProfileInput,
  saveStaffInput,
  setBookingStatusInput,
  changePasswordInput,
  setPasswordInput,
  setStaffServicesInput,
  setWorkingHoursInput,
  signInInput,
  timeOffInstants,
} from "./schemas";

const ID = "00000000-0000-4000-8000-0000000000a1";
const ID2 = "00000000-0000-4000-8000-0000000000b1";
const TODAY = "2026-12-06";

describe("parseCalendarQuery", () => {
  it("defaults to today's day view for all staff", () => {
    expect(parseCalendarQuery({}, TODAY)).toEqual({ view: "day", date: TODAY });
  });

  it("reads valid params", () => {
    expect(parseCalendarQuery({ view: "week", date: "2026-12-10", staff: ID }, TODAY)).toEqual({
      view: "week",
      date: "2026-12-10",
      staffId: ID,
    });
  });

  it("falls back per param on garbage instead of failing", () => {
    expect(
      parseCalendarQuery({ view: "month", date: "2026-02-30", staff: "'; drop" }, TODAY),
    ).toEqual({ view: "day", date: TODAY });
  });

  it("takes the first value of repeated params", () => {
    expect(parseCalendarQuery({ view: ["week", "day"], date: ["2026-12-08"] }, TODAY)).toEqual({
      view: "week",
      date: "2026-12-08",
    });
  });
});

describe("signInInput", () => {
  it("trims and lowercases the email", () => {
    expect(signInInput.parse({ email: " Owner@Demo.Test ", password: "x" })).toEqual({
      email: "owner@demo.test",
      password: "x",
    });
  });

  it("rejects bad emails and empty or huge passwords", () => {
    expect(signInInput.safeParse({ email: "nope", password: "x" }).success).toBe(false);
    expect(signInInput.safeParse({ email: "a@b.ge", password: "" }).success).toBe(false);
    expect(signInInput.safeParse({ email: "a@b.ge", password: "x".repeat(201) }).success).toBe(
      false,
    );
  });
});

describe("setBookingStatusInput", () => {
  it("accepts known statuses only", () => {
    expect(setBookingStatusInput.safeParse({ bookingId: ID, status: "done" }).success).toBe(true);
    expect(setBookingStatusInput.safeParse({ bookingId: ID, status: "deleted" }).success).toBe(
      false,
    );
    expect(setBookingStatusInput.safeParse({ bookingId: "1", status: "done" }).success).toBe(false);
  });
});

describe("manualBookingInput", () => {
  const base = { staffId: ID, serviceId: ID2, date: "2026-12-10", time: "19:07" };

  it("accepts any minute and optional customer fields", () => {
    expect(manualBookingInput.parse(base)).toEqual(base);
  });

  it("turns blank optional fields into undefined and trims", () => {
    expect(manualBookingInput.parse({ ...base, customerName: "  ", customerPhone: "" })).toEqual(
      base,
    );
    expect(manualBookingInput.parse({ ...base, customerName: " ნიკა " }).customerName).toBe("ნიკა");
  });

  it("rejects invalid dates, times and long names", () => {
    expect(manualBookingInput.safeParse({ ...base, date: "2026-13-01" }).success).toBe(false);
    expect(manualBookingInput.safeParse({ ...base, time: "24:00" }).success).toBe(false);
    expect(manualBookingInput.safeParse({ ...base, customerName: "x".repeat(101) }).success).toBe(
      false,
    );
  });
});

describe("saveServiceInput", () => {
  const base = { name: "Haircut", priceGel: 30, durationMin: 30, sortOrder: 0, active: true };

  it("accepts a valid service with or without id", () => {
    expect(saveServiceInput.safeParse(base).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, id: ID }).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, priceGel: 99999.99 }).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, priceGel: 12.5 }).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, priceGel: 0.1 + 0.2 }).success).toBe(true);
  });

  it("enforces price range and 2 decimals", () => {
    expect(saveServiceInput.safeParse({ ...base, priceGel: -1 }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, priceGel: 100000 }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, priceGel: 1.005 }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, priceGel: Number.NaN }).success).toBe(false);
  });

  it("enforces duration 5–600 in steps of 5", () => {
    expect(saveServiceInput.safeParse({ ...base, durationMin: 5 }).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, durationMin: 600 }).success).toBe(true);
    expect(saveServiceInput.safeParse({ ...base, durationMin: 0 }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, durationMin: 605 }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, durationMin: 32 }).success).toBe(false);
  });

  it("trims the name and requires 1–100 chars", () => {
    expect(saveServiceInput.parse({ ...base, name: "  Beard  " }).name).toBe("Beard");
    expect(saveServiceInput.safeParse({ ...base, name: "   " }).success).toBe(false);
    expect(saveServiceInput.safeParse({ ...base, name: "x".repeat(101) }).success).toBe(false);
  });
});

describe("saveStaffInput / setStaffServicesInput", () => {
  it("validates staff", () => {
    expect(saveStaffInput.safeParse({ name: "ლუკა", sortOrder: 1, active: true }).success).toBe(
      true,
    );
    expect(saveStaffInput.safeParse({ name: "", sortOrder: 1, active: true }).success).toBe(false);
    expect(saveStaffInput.safeParse({ name: "a", sortOrder: 1.5, active: true }).success).toBe(
      false,
    );
  });

  it("dedupes service ids and allows an empty set", () => {
    expect(setStaffServicesInput.parse({ staffId: ID, serviceIds: [ID2, ID2] }).serviceIds).toEqual(
      [ID2],
    );
    expect(setStaffServicesInput.parse({ staffId: ID, serviceIds: [] }).serviceIds).toEqual([]);
    expect(setStaffServicesInput.safeParse({ staffId: ID, serviceIds: ["x"] }).success).toBe(false);
  });
});

describe("setWorkingHoursInput", () => {
  it("accepts ranges and an empty week (day off every day)", () => {
    expect(
      setWorkingHoursInput.safeParse({
        staffId: ID,
        ranges: [
          { weekday: 1, start: "10:00", end: "14:00" },
          { weekday: 1, start: "15:00", end: "23:59" },
        ],
      }).success,
    ).toBe(true);
    expect(setWorkingHoursInput.safeParse({ staffId: ID, ranges: [] }).success).toBe(true);
  });

  it("rejects bad weekdays, end not after start, and 24:00", () => {
    const bad = (r: object) => setWorkingHoursInput.safeParse({ staffId: ID, ranges: [r] }).success;
    expect(bad({ weekday: 7, start: "10:00", end: "11:00" })).toBe(false);
    expect(bad({ weekday: -1, start: "10:00", end: "11:00" })).toBe(false);
    expect(bad({ weekday: 1, start: "10:00", end: "10:00" })).toBe(false);
    expect(bad({ weekday: 1, start: "12:00", end: "10:00" })).toBe(false);
    expect(bad({ weekday: 1, start: "10:00", end: "24:00" })).toBe(false);
  });
});

describe("addTimeOffInput / timeOffInstants", () => {
  const base = {
    staffId: ID,
    startDate: "2026-12-10",
    startTime: "00:00",
    endDate: "2026-12-11",
    endTime: "00:00",
  };

  it("converts a whole local day to UTC instants (UTC+4)", () => {
    const input = addTimeOffInput.parse(base);
    const { start, end } = timeOffInstants(input);
    expect(start.toISOString()).toBe("2026-12-09T20:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-10T20:00:00.000Z");
  });

  it("requires end after start", () => {
    expect(addTimeOffInput.safeParse({ ...base, endDate: "2026-12-10" }).success).toBe(false);
    expect(addTimeOffInput.safeParse({ ...base, endDate: "2026-12-09" }).success).toBe(false);
  });

  it("caps the span at 366 days", () => {
    expect(addTimeOffInput.safeParse({ ...base, endDate: "2027-12-11" }).success).toBe(true);
    expect(addTimeOffInput.safeParse({ ...base, endDate: "2027-12-12" }).success).toBe(false);
  });

  it("trims the reason, drops blanks, and caps it at 200", () => {
    expect(addTimeOffInput.parse({ ...base, reason: "  ავად  " }).reason).toBe("ავად");
    expect(addTimeOffInput.parse({ ...base, reason: " " }).reason).toBeUndefined();
    expect(addTimeOffInput.safeParse({ ...base, reason: "x".repeat(201) }).success).toBe(false);
  });
});

describe("saveShopProfileInput", () => {
  it("trims, drops blank optional fields", () => {
    expect(saveShopProfileInput.parse({ name: " Demo ", address: " ", phone: "" })).toEqual({
      name: "Demo",
    });
  });

  it("limits lengths", () => {
    expect(saveShopProfileInput.safeParse({ name: "" }).success).toBe(false);
    expect(saveShopProfileInput.safeParse({ name: "a", address: "x".repeat(201) }).success).toBe(
      false,
    );
  });
});

describe("setPasswordInput", () => {
  it("needs 8+ characters and at most 72 UTF-8 bytes", () => {
    expect(setPasswordInput.safeParse({ password: "1234567" }).success).toBe(false);
    expect(setPasswordInput.safeParse({ password: "12345678" }).success).toBe(true);
    expect(setPasswordInput.safeParse({ password: "a".repeat(72) }).success).toBe(true);
    expect(setPasswordInput.safeParse({ password: "a".repeat(73) }).success).toBe(false);
    // Georgian letters are 3 bytes each: 24 fit, 25 don't.
    expect(setPasswordInput.safeParse({ password: "ა".repeat(24) }).success).toBe(true);
    expect(setPasswordInput.safeParse({ password: "ა".repeat(25) }).success).toBe(false);
  });
});

describe("changePasswordInput", () => {
  const ok = { currentPassword: "old-password", newPassword: "new-password" };

  it("accepts a current password and a valid new one", () => {
    expect(changePasswordInput.safeParse(ok).success).toBe(true);
  });

  it("applies the set-password rules to the new password (8+ chars, <= 72 bytes)", () => {
    expect(changePasswordInput.safeParse({ ...ok, newPassword: "1234567" }).success).toBe(false);
    expect(changePasswordInput.safeParse({ ...ok, newPassword: "a".repeat(72) }).success).toBe(
      true,
    );
    expect(changePasswordInput.safeParse({ ...ok, newPassword: "a".repeat(73) }).success).toBe(
      false,
    );
    expect(changePasswordInput.safeParse({ ...ok, newPassword: "ა".repeat(25) }).success).toBe(
      false,
    );
  });

  it("needs a current password of 1 to 72 bytes (any old length still works)", () => {
    expect(changePasswordInput.safeParse({ ...ok, currentPassword: "" }).success).toBe(false);
    expect(changePasswordInput.safeParse({ ...ok, currentPassword: "x" }).success).toBe(true);
    expect(changePasswordInput.safeParse({ ...ok, currentPassword: "a".repeat(73) }).success).toBe(
      false,
    );
  });

  it("refuses missing or non-string fields", () => {
    expect(changePasswordInput.safeParse({ newPassword: "new-password" }).success).toBe(false);
    expect(changePasswordInput.safeParse({ ...ok, currentPassword: 12345678 }).success).toBe(false);
  });
});

describe("confirmLinkQuery", () => {
  it("accepts invite/recovery with a token hash and rejects everything else", () => {
    const token_hash = "a".repeat(56);
    expect(confirmLinkQuery.safeParse({ token_hash, type: "invite" }).success).toBe(true);
    expect(confirmLinkQuery.safeParse({ token_hash, type: "recovery" }).success).toBe(true);
    for (const type of ["magiclink", "signup", "email_change", "email", ""]) {
      expect(confirmLinkQuery.safeParse({ token_hash, type }).success).toBe(false);
    }
    for (const bad of ["", "short", "a b".repeat(10), "<script>aaaa", "x".repeat(300)]) {
      expect(confirmLinkQuery.safeParse({ token_hash: bad, type: "invite" }).success).toBe(false);
    }
  });
});
