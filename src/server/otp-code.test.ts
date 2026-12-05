import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { OTP_SMS_MAX_CHARS, generateOtpCode, hashOtpCode, isOtpCode, otpSmsText } from "./otp-code";

const SECRET = "x".repeat(32);

describe("generateOtpCode", () => {
  it("always returns exactly 4 digits, including leading zeros", () => {
    for (let i = 0; i < 2000; i++) expect(generateOtpCode()).toMatch(/^\d{4}$/);
    expect(generateOtpCode(() => 7)).toBe("0007");
    expect(generateOtpCode(() => 0)).toBe("0000");
    expect(generateOtpCode(() => 9999)).toBe("9999");
  });

  it("asks the random source for the full 0000-9999 range", () => {
    let seen: [number, number] | undefined;
    generateOtpCode((min, max) => {
      seen = [min, max];
      return 1234;
    });
    expect(seen).toEqual([0, 10_000]);
  });
});

describe("isOtpCode", () => {
  it("accepts 4 ASCII digits only", () => {
    expect(isOtpCode("0123")).toBe(true);
    expect(isOtpCode("123")).toBe(false);
    expect(isOtpCode("12345")).toBe(false);
    expect(isOtpCode("12a4")).toBe(false);
    expect(isOtpCode(" 1234")).toBe(false);
    expect(isOtpCode("١٢٣٤")).toBe(false);
  });
});

describe("hashOtpCode", () => {
  it("is HMAC-SHA256(secret, phone:code) in hex", () => {
    const expected = createHmac("sha256", SECRET).update("+995555123456:1234").digest("hex");
    expect(hashOtpCode(SECRET, "+995555123456", "1234")).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });

  it("binds the code to the phone and the secret", () => {
    const base = hashOtpCode(SECRET, "+995555123456", "1234");
    expect(hashOtpCode(SECRET, "+995555123457", "1234")).not.toBe(base);
    expect(hashOtpCode(SECRET, "+995555123456", "1235")).not.toBe(base);
    expect(hashOtpCode("y".repeat(32), "+995555123456", "1234")).not.toBe(base);
  });
});

describe("otpSmsText", () => {
  it("puts the shop name in front of the Georgian text", () => {
    expect(otpSmsText("Demo Barbershop", "0420")).toBe("Demo Barbershop: თქვენი კოდია 0420");
  });

  it("fits one UCS-2 SMS segment even with a long shop name", () => {
    const text = otpSmsText("ძალიან გრძელი სახელი ".repeat(10), "1234");
    expect(text.length).toBeLessThanOrEqual(OTP_SMS_MAX_CHARS);
    expect(text.endsWith(": თქვენი კოდია 1234")).toBe(true);
  });

  it("does not split a surrogate pair when truncating", () => {
    const text = otpSmsText("✂️💈".repeat(40), "1234");
    expect(text.length).toBeLessThanOrEqual(OTP_SMS_MAX_CHARS);
    expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("falls back to just the text when the name is blank", () => {
    expect(otpSmsText("   ", "1234")).toBe("თქვენი კოდია 1234");
  });
});
