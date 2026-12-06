import { describe, expect, it } from "vitest";
import {
  apexOf,
  expectedDnsRecords,
  normalizeCustomDomain,
  parentDomains,
  VERCEL_A_RECORD,
} from "./domain";

const ROOT = "urigod.ge";
const ok = (domain: string) => ({ ok: true, domain });
const bad = { ok: false };

describe("normalizeCustomDomain", () => {
  it("strips scheme, path, query, port, trailing dot and www., lowercases", () => {
    expect(normalizeCustomDomain("madmen.ge", ROOT)).toEqual(ok("madmen.ge"));
    expect(normalizeCustomDomain("  MadMen.GE ", ROOT)).toEqual(ok("madmen.ge"));
    expect(normalizeCustomDomain("https://www.madmen.ge/booking?x=1#y", ROOT)).toEqual(
      ok("madmen.ge"),
    );
    expect(normalizeCustomDomain("http://madmen.ge:8080", ROOT)).toEqual(ok("madmen.ge"));
    expect(normalizeCustomDomain("madmen.ge.", ROOT)).toEqual(ok("madmen.ge"));
    expect(normalizeCustomDomain("WWW.madmen.ge", ROOT)).toEqual(ok("madmen.ge"));
    expect(normalizeCustomDomain("book.madmen.com.ge", ROOT)).toEqual(ok("book.madmen.com.ge"));
  });

  it("keeps punycode (xn--) and rejects raw non-ASCII", () => {
    expect(normalizeCustomDomain("xn--80ak6aa92e.com", ROOT)).toEqual(ok("xn--80ak6aa92e.com"));
    expect(normalizeCustomDomain("მადმენი.გე", ROOT)).toEqual(bad);
    expect(normalizeCustomDomain("madmén.ge", ROOT)).toEqual(bad);
  });

  it("rejects the platform's own domain and its subdomains", () => {
    for (const d of [
      "urigod.ge",
      "www.urigod.ge",
      "demo.urigod.ge",
      "a.b.urigod.ge",
      "APP.urigod.ge",
    ]) {
      expect(normalizeCustomDomain(d, ROOT)).toEqual(bad);
    }
    expect(normalizeCustomDomain("noturigod.ge", ROOT)).toEqual(ok("noturigod.ge"));
  });

  it("rejects IPs, localhost, single labels and junk", () => {
    for (const d of [
      "",
      "   ",
      "127.0.0.1",
      "http://10.0.0.1:3000/",
      "[::1]",
      "::1",
      "localhost",
      "demo.localhost",
      "madmen",
      "www.madmen",
      "www.",
      "madmen..ge",
      ".madmen.ge",
      "-madmen.ge",
      "madmen-.ge",
      "mad_men.ge",
      "mad men.ge",
      "user@madmen.ge",
      "madmen.123",
      "madmen.1ab",
      "www.www.madmen.ge",
      `${"a".repeat(64)}.ge`,
      `${"a.".repeat(127)}ge`,
    ]) {
      expect(normalizeCustomDomain(d, ROOT), d).toEqual(bad);
    }
  });

  it("works with the local root domain", () => {
    expect(normalizeCustomDomain("madmen.test", "localhost")).toEqual(ok("madmen.test"));
    expect(normalizeCustomDomain("demo.localhost", "localhost")).toEqual(bad);
  });
});

describe("apexOf", () => {
  it("returns the registrable domain", () => {
    expect(apexOf("madmen.ge")).toBe("madmen.ge");
    expect(apexOf("book.madmen.ge")).toBe("madmen.ge");
    expect(apexOf("madmen.com.ge")).toBe("madmen.com.ge");
    expect(apexOf("book.madmen.com.ge")).toBe("madmen.com.ge");
    expect(apexOf("a.b.example.com")).toBe("example.com");
  });
});

describe("expectedDnsRecords", () => {
  it("apex: A @ + www CNAME", () => {
    expect(expectedDnsRecords("madmen.ge", "madmen.ge")).toEqual([
      { type: "A", name: "@", value: VERCEL_A_RECORD },
      { type: "CNAME", name: "www", value: "cname.vercel-dns.com" },
    ]);
  });

  it("subdomain: one CNAME named relative to the apex", () => {
    expect(expectedDnsRecords("book.madmen.ge", "madmen.ge")).toEqual([
      { type: "CNAME", name: "book", value: "cname.vercel-dns.com" },
    ]);
    expect(expectedDnsRecords("a.b.madmen.com.ge", "madmen.com.ge")).toEqual([
      { type: "CNAME", name: "a.b", value: "cname.vercel-dns.com" },
    ]);
  });

  it("uses provider-recommended values when given", () => {
    expect(
      expectedDnsRecords("madmen.ge", "madmen.ge", { a: "1.2.3.4", cname: "x.vercel-dns-017.com" }),
    ).toEqual([
      { type: "A", name: "@", value: "1.2.3.4" },
      { type: "CNAME", name: "www", value: "x.vercel-dns-017.com" },
    ]);
  });
});

describe("normalizeCustomDomain platform blocklist (M6 review)", () => {
  it("refuses Vercel's own domains", () => {
    for (const d of [
      "vercel.app",
      "urigod.vercel.app",
      "x.y.vercel.app",
      "vercel.com",
      "api.vercel.com",
    ]) {
      expect(normalizeCustomDomain(d, ROOT), d).toEqual(bad);
    }
    expect(normalizeCustomDomain("notvercel.app", ROOT)).toEqual(ok("notvercel.app"));
  });

  it("refuses extra platform domains and their subdomains", () => {
    const extra = ["urigod.com", "Booking.Example.org."];
    for (const d of [
      "urigod.com",
      "www.urigod.com",
      "x.urigod.com",
      "booking.example.org",
      "a.booking.example.org",
    ]) {
      expect(normalizeCustomDomain(d, ROOT, extra), d).toEqual(bad);
    }
    expect(normalizeCustomDomain("example.org", ROOT, extra)).toEqual(ok("example.org"));
  });
});

describe("parentDomains", () => {
  it("lists every ancestor with at least two labels, nearest first", () => {
    expect(parentDomains("a.b.madmen.ge")).toEqual(["b.madmen.ge", "madmen.ge"]);
    expect(parentDomains("madmen.ge")).toEqual([]);
  });
});
