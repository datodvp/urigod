import { describe, expect, it } from "vitest";
import { RESERVED_SLUGS, isReservedSlug, slugProblem, suggestSlug } from "./slug";

describe("slugProblem", () => {
  it("accepts valid slugs", () => {
    for (const s of ["demo", "madmen", "a", "barber-1", "x".repeat(40), "a-b-c", "123"]) {
      expect(slugProblem(s)).toBeNull();
    }
  });

  it("rejects malformed slugs like the DB CHECK", () => {
    for (const s of ["", "-a", "a-", "Demo", "a_b", "a.b", "a b", "x".repeat(41), "ქართული"]) {
      expect(slugProblem(s)).toBe("invalid");
    }
  });

  it("rejects every reserved name", () => {
    for (const s of RESERVED_SLUGS) expect(slugProblem(s)).toBe("reserved");
    expect(isReservedSlug("admin")).toBe(true);
    expect(isReservedSlug("admins")).toBe(false);
  });

  it("matches the SQL list (is_reserved_slug, latest in 20261209000002_admin_hardening.sql)", () => {
    expect([...RESERVED_SLUGS].sort()).toEqual(
      [
        "app",
        "admin",
        "www",
        "api",
        "mail",
        "smtp",
        "static",
        "assets",
        "cdn",
        "status",
        "help",
        "support",
        "docs",
        "blog",
        "dashboard",
        "login",
        "auth",
        "root",
        "test",
        "dev",
        "staging",
        "ns",
        "ns1",
        "ns2",
        "mx",
        "ftp",
        "m",
        "email",
        "billing",
        "vercel",
        "www1",
        "webmail",
      ].sort(),
    );
  });
});

describe("suggestSlug", () => {
  it("transliterates Georgian", () => {
    expect(suggestSlug("ბარბერშოპი მადმენი")).toBe("barbershopi-madmeni");
    expect(suggestSlug("ჭაღარა წვერი")).toBe("chaghara-tsveri");
    expect(suggestSlug("ყავა ჟოლო ხაჭაპური")).toBe("qava-zholo-khachapuri");
  });

  it("folds Mtavruli capitals", () => {
    expect(suggestSlug("ᲛᲐᲓ")).toBe("mad");
  });

  it("handles Latin, accents, symbols and digits", () => {
    expect(suggestSlug("Test Salon")).toBe("test-salon");
    expect(suggestSlug("  Café & Co. #1 ")).toBe("cafe-co-1");
    expect(suggestSlug("!!!")).toBe("");
  });

  it("produces valid slugs of at most 40 characters", () => {
    const s = suggestSlug("ა".repeat(39) + " ბბბ");
    expect(s.length).toBeLessThanOrEqual(40);
    expect(slugProblem(s)).toBeNull();
    expect(slugProblem(suggestSlug("ბარბერ შოპი 7"))).toBeNull();
  });
});
