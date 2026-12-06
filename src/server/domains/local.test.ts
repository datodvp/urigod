import { describe, expect, it } from "vitest";
import { LocalDomainProvider } from "./local";
import { DomainProviderError } from "./types";

describe("LocalDomainProvider (development simulation)", () => {
  it("is pending after add and on the first refresh, verified from the second refresh", async () => {
    const p = new LocalDomainProvider(new Map());
    const added = await p.add("madmen.test");
    expect(added).toMatchObject({ verified: false, misconfigured: true });
    expect(added.records).toEqual([
      { type: "A", name: "@", value: "76.76.21.21" },
      { type: "CNAME", name: "www", value: "cname.vercel-dns.com" },
    ]);
    expect(added.message).toMatch(/simulation/i);
    expect((await p.get("madmen.test")).verified).toBe(false);
    expect(await p.get("madmen.test")).toEqual({
      verified: true,
      misconfigured: false,
      records: [],
      message: null,
    });
  });

  it("starts over after remove, and survives an unknown domain (server restart)", async () => {
    const p = new LocalDomainProvider(new Map());
    await p.add("madmen.test");
    await p.get("madmen.test");
    await p.remove("madmen.test");
    await p.remove("never-added.test");
    expect((await p.get("madmen.test")).verified).toBe(false);
    expect((await p.get("madmen.test")).verified).toBe(true);
  });

  it("simulates provider errors for taken.* and fail.* domains", async () => {
    const p = new LocalDomainProvider(new Map());
    await expect(p.add("taken.test")).rejects.toMatchObject({ code: "domain_taken" });
    await expect(p.add("fail.test")).rejects.toBeInstanceOf(DomainProviderError);
    await expect(p.add("fail.test")).rejects.toMatchObject({ code: "provider_error" });
  });
});
