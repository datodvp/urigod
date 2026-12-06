import { describe, expect, it } from "vitest";
import { INVITE_LINK_TTL_MS, buildInviteLink, normalizeEmail } from "./invite-link";

const NOW = new Date("2026-12-09T10:00:00Z");

describe("buildInviteLink", () => {
  it("points at the dashboard confirm route with the hashed token and type, valid 24 h", () => {
    expect(
      buildInviteLink({
        appUrl: "https://app.urigod.ge",
        hashedToken: "abc123",
        type: "invite",
        now: NOW,
      }),
    ).toEqual({
      link: "https://app.urigod.ge/auth/confirm?token_hash=abc123&type=invite",
      kind: "invite",
      expiresAt: "2026-12-10T10:00:00.000Z",
    });
    expect(INVITE_LINK_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("URL-encodes the token and supports recovery links", () => {
    const l = buildInviteLink({
      appUrl: "http://app.localhost:3000",
      hashedToken: "a+b/c=",
      type: "recovery",
      now: NOW,
    });
    expect(l.link).toBe(
      "http://app.localhost:3000/auth/confirm?token_hash=a%2Bb%2Fc%3D&type=recovery",
    );
    expect(l.kind).toBe("recovery");
  });
});

describe("normalizeEmail", () => {
  it("trims and lowercases valid emails, rejects junk", () => {
    expect(normalizeEmail("  Owner@Madmen.GE ")).toBe("owner@madmen.ge");
    for (const bad of [
      "",
      "owner",
      "owner@",
      "@madmen.ge",
      "a b@c.ge",
      `${"a".repeat(250)}@c.ge`,
    ]) {
      expect(normalizeEmail(bad), bad).toBeNull();
    }
  });
});
