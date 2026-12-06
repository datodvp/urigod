import { describe, expect, it } from "vitest";
import { shopSiteUrl } from "./site-url";

describe("shopSiteUrl", () => {
  it("uses https and the custom domain when the shop has one", () => {
    expect(
      shopSiteUrl(
        { slug: "madmen", customDomain: "madmen.ge" },
        { rootDomain: "urigod.ge", requestHost: "app.urigod.ge", development: false },
      ),
    ).toBe("https://madmen.ge");
  });

  it("uses https://{slug}.{root} in production without a port", () => {
    expect(
      shopSiteUrl(
        { slug: "madmen", customDomain: null },
        { rootDomain: "urigod.ge", requestHost: "app.urigod.ge:8443", development: false },
      ),
    ).toBe("https://madmen.urigod.ge");
  });

  it("uses http and the dashboard's port in development", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null },
        { rootDomain: "localhost", requestHost: "app.localhost:3000", development: true },
      ),
    ).toBe("http://demo.localhost:3000");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null },
        { rootDomain: "localhost", requestHost: "app.localhost", development: true },
      ),
    ).toBe("http://demo.localhost");
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null },
        { rootDomain: "localhost", requestHost: null, development: true },
      ),
    ).toBe("http://demo.localhost");
  });

  it("ignores a garbage port", () => {
    expect(
      shopSiteUrl(
        { slug: "demo", customDomain: null },
        { rootDomain: "localhost", requestHost: "app.localhost:abc", development: true },
      ),
    ).toBe("http://demo.localhost");
  });
});
