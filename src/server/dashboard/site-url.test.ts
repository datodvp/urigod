import { describe, expect, it } from "vitest";
import { dashboardAppUrl, shopSiteUrl } from "./site-url";

describe("shopSiteUrl", () => {
  it("uses https and the custom domain when it is verified", () => {
    expect(
      shopSiteUrl(
        { slug: "madmen", customDomain: "madmen.ge", domainStatus: "verified" },
        { rootDomain: "urigod.ge", requestHost: "app.urigod.ge", development: false },
      ),
    ).toBe("https://madmen.ge");
  });

  it("uses https://{slug}.{root} in production without a port", () => {
    expect(
      shopSiteUrl(
        { slug: "madmen", customDomain: null, domainStatus: null },
        { rootDomain: "urigod.ge", requestHost: "app.urigod.ge:8443", development: false },
      ),
    ).toBe("https://madmen.urigod.ge");
  });

  it("uses http and the dashboard's port in development", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", requestHost: "app.localhost:3000", development: true },
      ),
    ).toBe("http://demo.localhost:3000");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", requestHost: "app.localhost", development: true },
      ),
    ).toBe("http://demo.localhost");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", requestHost: null, development: true },
      ),
    ).toBe("http://demo.localhost");
  });

  it("ignores a garbage port", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", requestHost: "app.localhost:abc", development: true },
      ),
    ).toBe("http://demo.localhost");
  });
});

describe("shopSiteUrl with an explicit port (reminder job, no request)", () => {
  it("uses the given dev port and ignores it in production", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", port: 3000, development: true },
      ),
    ).toBe("http://demo.localhost:3000");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "localhost", port: "3001", development: true },
      ),
    ).toBe("http://demo.localhost:3001");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        { rootDomain: "urigod.ge", port: 3000, development: false },
      ),
    ).toBe("https://demo.urigod.ge");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: "demo.ge", domainStatus: "verified" },
        { rootDomain: "localhost", port: 3000, development: true },
      ),
    ).toBe("https://demo.ge");
  });

  it("prefers the explicit port over the request host and rejects garbage", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null, domainStatus: null },
        {
          rootDomain: "localhost",
          port: 4000,
          requestHost: "app.localhost:3000",
          development: true,
        },
      ),
    ).toBe("http://demo.localhost:4000");
    for (const port of [0, 70000, "abc", "", null]) {
      expect(
        shopSiteUrl(
          { slug: "demo", customDomain: null, domainStatus: null },
          { rootDomain: "localhost", port, development: true },
        ),
      ).toBe("http://demo.localhost");
    }
  });
});

describe("shopSiteUrl and the domain status (only verified custom domains are used)", () => {
  it("falls back to the slug URL while the domain is pending or misconfigured", () => {
    for (const domainStatus of ["pending", "misconfigured", null] as const) {
      expect(
        shopSiteUrl(
          { slug: "madmen", customDomain: "madmen.ge", domainStatus },
          { rootDomain: "urigod.ge", development: false },
        ),
      ).toBe("https://madmen.urigod.ge");
    }
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: "demo.ge", domainStatus: "pending" },
        { rootDomain: "localhost", port: 3000, development: true },
      ),
    ).toBe("http://demo.localhost:3000");
  });
});

describe("dashboardAppUrl", () => {
  it("is https://app.{root} in production", () => {
    expect(
      dashboardAppUrl({
        rootDomain: "urigod.ge",
        development: false,
        requestHost: "admin.urigod.ge:8443",
      }),
    ).toBe("https://app.urigod.ge");
  });

  it("is http://app.{root}:{port} in development (request port first, then the explicit port)", () => {
    expect(
      dashboardAppUrl({
        rootDomain: "localhost",
        development: true,
        requestHost: "admin.localhost:3001",
      }),
    ).toBe("http://app.localhost:3001");
    expect(dashboardAppUrl({ rootDomain: "localhost", development: true, port: 3000 })).toBe(
      "http://app.localhost:3000",
    );
    expect(
      dashboardAppUrl({
        rootDomain: "localhost",
        development: true,
        requestHost: "admin.localhost",
        port: 3000,
      }),
    ).toBe("http://app.localhost:3000");
    expect(dashboardAppUrl({ rootDomain: "localhost", development: true })).toBe(
      "http://app.localhost",
    );
  });
});
