import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isCancelToken, isSessionToken, newSessionToken, sha256Hex } from "./tokens";

describe("session tokens", () => {
  it("are 32 random bytes in base64url (43 chars) and unique", () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(a).not.toBe(b);
    expect(isSessionToken(a)).toBe(true);
  });

  it("rejects malformed cookie values before touching the DB", () => {
    expect(isSessionToken("")).toBe(false);
    expect(isSessionToken("a".repeat(42))).toBe(false);
    expect(isSessionToken("a".repeat(44))).toBe(false);
    expect(isSessionToken("a".repeat(42) + "=")).toBe(false);
    expect(isSessionToken("a".repeat(42) + "+")).toBe(false);
  });

  it("are stored as sha256 hex", () => {
    expect(sha256Hex("abc")).toBe(createHash("sha256").update("abc").digest("hex"));
    expect(sha256Hex("abc")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("isCancelToken", () => {
  it("matches the DB default: 24 random bytes as hex", () => {
    expect(isCancelToken("ab".repeat(24))).toBe(true);
    expect(isCancelToken("AB".repeat(24))).toBe(false);
    expect(isCancelToken("ab".repeat(23))).toBe(false);
    expect(isCancelToken("zz".repeat(24))).toBe(false);
  });
});
