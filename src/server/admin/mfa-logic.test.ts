import { describe, expect, it } from "vitest";
import { adminMfaStateFor, mfaQrDataUrl, mfaVerifyInput, pickVerifyFactor } from "./mfa-logic";

const F1 = "11111111-1111-4111-8111-111111111111";
const F2 = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

describe("adminMfaStateFor", () => {
  it("aal2 → done, regardless of factors", () => {
    expect(adminMfaStateFor("aal2", false)).toBe("done");
    expect(adminMfaStateFor("aal2", true)).toBe("done");
  });

  it("aal1 → enroll without a verified TOTP factor, challenge with one", () => {
    expect(adminMfaStateFor("aal1", false)).toBe("enroll");
    expect(adminMfaStateFor("aal1", true)).toBe("challenge");
  });

  it("anything else → null", () => {
    expect(adminMfaStateFor(undefined, true)).toBeNull();
    expect(adminMfaStateFor("aal3", true)).toBeNull();
    expect(adminMfaStateFor(null, false)).toBeNull();
  });
});

describe("pickVerifyFactor", () => {
  const factors = [
    { id: F1, factor_type: "totp", status: "verified" },
    { id: F2, factor_type: "totp", status: "unverified" },
    { id: OTHER, factor_type: "phone", status: "verified" },
  ];

  it("uses the client's factor when it is one of the caller's verified TOTP factors", () => {
    expect(pickVerifyFactor(factors, F1)).toBe(F1);
  });

  it("ignores a client-sent UNVERIFIED factor once a verified one exists (M7 review, finding 4)", () => {
    expect(pickVerifyFactor(factors, F2)).toBe(F1);
  });

  it("accepts the client's unverified factor only while no verified TOTP factor exists (enrollment)", () => {
    const enrolling = [{ id: F2, factor_type: "totp", status: "unverified" }];
    expect(pickVerifyFactor(enrolling, F2)).toBe(F2);
    expect(pickVerifyFactor(enrolling, undefined)).toBeNull();
    expect(pickVerifyFactor(enrolling, OTHER)).toBeNull();
  });

  it("ignores a foreign or non-TOTP factor id and falls back to the verified TOTP factor", () => {
    expect(pickVerifyFactor(factors, "44444444-4444-4444-8444-444444444444")).toBe(F1);
    expect(pickVerifyFactor(factors, OTHER)).toBe(F1);
  });

  it("uses the verified TOTP factor when no id is sent", () => {
    expect(pickVerifyFactor(factors, undefined)).toBe(F1);
  });

  it("returns null when there is nothing to verify", () => {
    expect(pickVerifyFactor([], undefined)).toBeNull();
    expect(
      pickVerifyFactor([{ id: F2, factor_type: "totp", status: "unverified" }], undefined),
    ).toBeNull();
    expect(pickVerifyFactor([], F1)).toBeNull();
  });
});

describe("mfaQrDataUrl", () => {
  it("percent-encodes the SVG so # and quotes survive in <img src>", () => {
    const svg = '<svg fill="#000"><path d="M0 0"/></svg>';
    const url = mfaQrDataUrl(`data:image/svg+xml;utf-8,${svg}`);
    expect(url.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    expect(url).not.toContain("#");
    expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toBe(svg);
  });

  it("accepts raw SVG markup too", () => {
    const url = mfaQrDataUrl("<svg/>");
    expect(url).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent("<svg/>")}`);
  });
});

describe("mfaVerifyInput", () => {
  it("needs exactly 6 digits", () => {
    expect(mfaVerifyInput.safeParse({ code: "123456" }).success).toBe(true);
    expect(mfaVerifyInput.safeParse({ code: " 123456 " }).data?.code).toBe("123456");
    for (const code of ["12345", "1234567", "12345a", "١٢٣٤٥٦", "", "123 456"]) {
      expect(mfaVerifyInput.safeParse({ code }).success).toBe(false);
    }
  });

  it("accepts an optional uuid factor id", () => {
    expect(mfaVerifyInput.safeParse({ code: "123456", factorId: F1 }).success).toBe(true);
    expect(mfaVerifyInput.safeParse({ code: "123456", factorId: "x" }).success).toBe(false);
  });
});
