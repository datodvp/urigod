import { describe, expect, it } from "vitest";
import { classifyHost, routeHostMatches } from "./hosts";

describe("classifyHost", () => {
  const root = "urigod.ge";

  it("routes platform hosts", () => {
    expect(classifyHost("urigod.ge", root)).toEqual({ kind: "landing" });
    expect(classifyHost("www.urigod.ge", root)).toEqual({ kind: "landing" });
    expect(classifyHost("app.urigod.ge", root)).toEqual({ kind: "app" });
    expect(classifyHost("ADMIN.urigod.ge.", root)).toEqual({ kind: "admin" });
  });

  it("routes shop subdomains by slug", () => {
    expect(classifyHost("madmen.urigod.ge", root)).toEqual({
      kind: "site",
      lookup: { slug: "madmen" },
    });
    expect(classifyHost("a.b.urigod.ge", root)).toEqual({ kind: "site", lookup: { slug: "" } });
  });

  it("routes custom domains, ignoring www and port", () => {
    expect(classifyHost("www.Madmen.ge:443", root)).toEqual({
      kind: "site",
      lookup: { domain: "madmen.ge" },
    });
  });

  it("works with localhost in development", () => {
    expect(classifyHost("localhost:3000", "localhost")).toEqual({ kind: "landing" });
    expect(classifyHost("app.localhost:3000", "localhost")).toEqual({ kind: "app" });
    expect(classifyHost("demo.localhost:3000", "localhost")).toEqual({
      kind: "site",
      lookup: { slug: "demo" },
    });
  });
});

describe("routeHostMatches", () => {
  it("accepts the host the proxy put in the path (with port, encoded)", () => {
    expect(routeHostMatches("demo.localhost%3A3000", "demo.localhost:3000")).toBe(true);
    expect(routeHostMatches("demo.localhost:3000", "demo.localhost:3000")).toBe(true);
    expect(routeHostMatches("madmen.urigod.ge", "MadMen.Urigod.GE.")).toBe(true);
  });

  it("rejects a different host than the one the request came in on", () => {
    expect(routeHostMatches("demo.localhost", "localhost:3000")).toBe(false);
    expect(routeHostMatches("other.urigod.ge", "madmen.urigod.ge")).toBe(false);
    expect(routeHostMatches("www.madmen.ge", "madmen.ge")).toBe(false);
  });

  it("rejects missing or malformed values", () => {
    expect(routeHostMatches("demo.localhost", null)).toBe(false);
    expect(routeHostMatches("", "")).toBe(false);
    expect(routeHostMatches("%E0%A4%A", "demo.localhost")).toBe(false);
  });
});
