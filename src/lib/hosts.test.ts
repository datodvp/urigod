import { describe, expect, it } from "vitest";
import { classifyHost } from "./hosts";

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
