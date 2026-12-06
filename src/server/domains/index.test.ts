import { describe, expect, it } from "vitest";
import { domainProviderFor } from "./index";

describe("domainProviderFor", () => {
  it("uses Vercel when token and project are set (any environment)", () => {
    for (const NODE_ENV of ["production", "development"]) {
      expect(domainProviderFor({ VERCEL_TOKEN: "t", VERCEL_PROJECT_ID: "p", NODE_ENV }).name).toBe(
        "vercel",
      );
    }
  });

  it("uses the local simulation in development without Vercel config", () => {
    expect(domainProviderFor({ NODE_ENV: "development" }).name).toBe("local");
    expect(domainProviderFor({}).name).toBe("local");
  });

  it("is unavailable in production without config, or with half a config", () => {
    for (const env of [
      { NODE_ENV: "production" },
      { NODE_ENV: "development", VERCEL_TOKEN: "t" },
      { NODE_ENV: "production", VERCEL_PROJECT_ID: "p" },
    ]) {
      expect(() => domainProviderFor(env)).toThrowError(
        expect.objectContaining({ code: "provider_unavailable" }),
      );
    }
  });
});
