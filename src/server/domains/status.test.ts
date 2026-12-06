import { describe, expect, it } from "vitest";
import { nextDomainStatus } from "./status";

const ok = { verified: true, misconfigured: false };

describe("nextDomainStatus", () => {
  it("is verified only when the provider verified it and DNS is configured", () => {
    expect(nextDomainStatus("pending", ok)).toBe("verified");
    expect(nextDomainStatus("misconfigured", ok)).toBe("verified");
    expect(nextDomainStatus("verified", ok)).toBe("verified");
  });

  it("stays pending until it has worked once", () => {
    expect(nextDomainStatus("pending", { verified: true, misconfigured: true })).toBe("pending");
    expect(nextDomainStatus("pending", { verified: false, misconfigured: false })).toBe("pending");
    expect(nextDomainStatus(null, { verified: false, misconfigured: true })).toBe("pending");
  });

  it("becomes misconfigured when a verified domain breaks, and stays so", () => {
    expect(nextDomainStatus("verified", { verified: true, misconfigured: true })).toBe(
      "misconfigured",
    );
    expect(nextDomainStatus("verified", { verified: false, misconfigured: false })).toBe(
      "misconfigured",
    );
    expect(nextDomainStatus("misconfigured", { verified: true, misconfigured: true })).toBe(
      "misconfigured",
    );
  });
});
