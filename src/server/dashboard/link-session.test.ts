import { describe, expect, it } from "vitest";
import { LINK_SESSION_MAX_AGE_SEC, isFreshLinkSession } from "./link-session";

const NOW = 1_800_000_000;

describe("isFreshLinkSession", () => {
  it("accepts a session signed in by an invite/recovery link within 15 minutes", () => {
    for (const method of ["otp", "recovery", "invite"]) {
      expect(isFreshLinkSession([{ method, timestamp: NOW - 60 }], NOW), method).toBe(true);
    }
    expect(LINK_SESSION_MAX_AGE_SEC).toBe(15 * 60);
    expect(isFreshLinkSession([{ method: "otp", timestamp: NOW - 900 }], NOW)).toBe(true);
  });

  it("refuses password sessions, old link sessions and garbage", () => {
    expect(isFreshLinkSession([{ method: "password", timestamp: NOW - 10 }], NOW)).toBe(false);
    expect(isFreshLinkSession([{ method: "otp", timestamp: NOW - 901 }], NOW)).toBe(false);
    expect(isFreshLinkSession([{ method: "otp", timestamp: NOW + 600 }], NOW)).toBe(false);
    for (const amr of [
      undefined,
      null,
      "otp",
      [],
      [{ method: "otp" }],
      [null],
      [{ timestamp: NOW }],
    ]) {
      expect(isFreshLinkSession(amr, NOW), JSON.stringify(amr)).toBe(false);
    }
  });

  it("accepts when any entry is a fresh link method", () => {
    expect(
      isFreshLinkSession(
        [
          { method: "password", timestamp: NOW - 5000 },
          { method: "recovery", timestamp: NOW - 30 },
        ],
        NOW,
      ),
    ).toBe(true);
  });
});
