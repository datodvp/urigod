import { describe, expect, it } from "vitest";
import {
  formatGeorgianMobile,
  maskPhone,
  maskPhonesIn,
  normalizeGeorgianMobile,
  normalizeGeorgianPhone,
} from "./phone";

describe("normalizeGeorgianMobile", () => {
  it.each([
    ["555123456", "+995555123456"],
    ["555 12 34 56", "+995555123456"],
    ["555-12-34-56", "+995555123456"],
    ["(555) 12-34-56", "+995555123456"],
    ["+995 555 123 456", "+995555123456"],
    ["+995555123456", "+995555123456"],
    ["995555123456", "+995555123456"],
    ["00995 555 12 34 56", "+995555123456"],
    ["  599 00 11 22  ", "+995599001122"],
    ["+995 (599) 00-11-22", "+995599001122"],
  ])("accepts %j", (input, expected) => {
    expect(normalizeGeorgianMobile(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "55512345", // 8 digits
    "5551234567", // 10 digits
    "455123456", // not a mobile prefix
    "322123456", // Tbilisi landline
    "+995 322 12 34 56",
    "+1 555 123 4567",
    "+9955551234567",
    "0555123456", // trunk zero is not used for mobiles
    "555.12.34.56", // dots are not an accepted separator
    "555123456a",
    "++995555123456",
    "995+555123456",
    "５５５１２３４５６", // full-width digits
  ])("rejects %j", (input) => {
    expect(normalizeGeorgianMobile(input)).toBeNull();
  });
});

describe("formatGeorgianMobile", () => {
  it("formats an E.164 Georgian mobile for display", () => {
    expect(formatGeorgianMobile("+995555123456")).toBe("555 12 34 56");
  });

  it("returns anything else unchanged", () => {
    expect(formatGeorgianMobile("+14155550100")).toBe("+14155550100");
    expect(formatGeorgianMobile("garbage")).toBe("garbage");
  });
});

describe("maskPhone", () => {
  it("masks a Georgian mobile, keeping the operator prefix and last two digits", () => {
    expect(maskPhone("+995555123456")).toBe("+995 555 •• •• 56");
  });

  it("masks other numbers keeping only the first 4 and last 2 characters", () => {
    expect(maskPhone("+14155550100")).toBe("+141 ••• 00");
    expect(maskPhone("555123456")).toBe("5551 ••• 56");
  });

  it("never returns short inputs in full", () => {
    expect(maskPhone("12345")).toBe("•••");
    expect(maskPhone("")).toBe("•••");
  });
});

describe("maskPhonesIn", () => {
  it("masks every phone-looking digit run in a log message", () => {
    expect(maskPhonesIn("Key (phone)=(+995555123456) already exists for 995599001122")).toBe(
      "Key (phone)=(+995 555 •• •• 56) already exists for 9955 ••• 22",
    );
    expect(maskPhonesIn("call 555 12 34 56 now")).toBe("call 5551 ••• 56 now");
  });

  it("leaves UUIDs, dates and short numbers alone", () => {
    expect(maskPhonesIn("id 550e8400-e29b-41d4-a716-446655440000")).toBe(
      "id 550e8400-e29b-41d4-a716-446655440000",
    );
    expect(maskPhonesIn("code 23505 at 12:30, 2026-12-06")).toBe("code 23505 at 12:30, 2026-12-06");
  });
});

describe("normalizeGeorgianPhone (mobile or landline)", () => {
  it.each([
    ["555 12 34 56", "+995555123456"],
    ["322 12 34 56", "+995322123456"], // Tbilisi
    ["032 2 12 34 56", "+995322123456"], // old trunk zero
    ["+995 32 2 12 34 56", "+995322123456"],
    ["00995 422 27 00 00", "+995422270000"], // Batumi
    ["706 00 11 22", "+995706001122"],
  ])("accepts %j", (input, expected) => {
    expect(normalizeGeorgianPhone(input)).toBe(expected);
  });

  it.each([
    "",
    "12345",
    "122123456",
    "022123456",
    "3221234567",
    "+1 555 123 4567",
    "+995 0322 123 456",
  ])("rejects %j", (input) => {
    expect(normalizeGeorgianPhone(input)).toBeNull();
  });
});
