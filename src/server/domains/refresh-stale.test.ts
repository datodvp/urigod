import { describe, expect, it } from "vitest";
import {
  STALE_DOMAIN_AGE_MS,
  refreshStaleDomains,
  type RefreshStaleDeps,
  type StaleDomainRow,
} from "./refresh-stale";
import { DomainProviderError, type DomainProvider, type ProviderDomainState } from "./types";

const NOW = new Date("2026-12-10T12:00:00Z");
const OK: ProviderDomainState = {
  verified: true,
  misconfigured: false,
  records: [],
  message: null,
};
const BROKEN: ProviderDomainState = {
  verified: true,
  misconfigured: true,
  records: [{ type: "A", name: "@", value: "76.76.21.21" }],
  message: "DNS records are not set yet or point elsewhere.",
};

const row = (
  n: number,
  status: StaleDomainRow["custom_domain_status"] = "verified",
): StaleDomainRow => ({
  id: `shop-${n}`,
  custom_domain: `d${n}.ge`,
  custom_domain_status: status,
});

function harness(
  rows: StaleDomainRow[],
  get: (domain: string) => Promise<ProviderDomainState>,
  opts: { providerThrows?: boolean; elapsed?: () => number } = {},
) {
  const saved: {
    id: string;
    domain: string;
    status: string;
    message: string | null;
    checkedAt: string;
  }[] = [];
  const errors: string[] = [];
  const loads: { cutoff: string; limit: number }[] = [];
  const provider: DomainProvider = {
    name: "local",
    add: async () => OK,
    get,
    remove: async () => {},
    expectedRecords: () => [],
  };
  const deps: RefreshStaleDeps = {
    loadStale: async (cutoff, limit) => {
      loads.push({ cutoff, limit });
      return rows.slice(0, limit);
    },
    provider: () => {
      if (opts.providerThrows)
        throw new DomainProviderError("provider_unavailable", "not configured");
      return provider;
    },
    save: async (r, u) => {
      saved.push({ id: r.id, domain: r.custom_domain, ...u });
    },
    elapsedMs: opts.elapsed ?? (() => 0),
    log: { info: () => {}, error: (...a: unknown[]) => errors.push(a.map(String).join(" ")) },
  };
  return { deps, saved, errors, loads };
}

describe("refreshStaleDomains", () => {
  it("loads domains not checked for 24 h (oldest first, limit) and stores the new state", async () => {
    const h = harness([row(1), row(2, "misconfigured")], async (d) =>
      d === "d1.ge" ? BROKEN : OK,
    );
    const r = await refreshStaleDomains(NOW, { limit: 3 }, h.deps);

    expect(h.loads).toEqual([
      { cutoff: new Date(NOW.getTime() - STALE_DOMAIN_AGE_MS).toISOString(), limit: 3 },
    ]);
    expect(STALE_DOMAIN_AGE_MS).toBe(24 * 3600 * 1000);
    expect(h.saved).toEqual([
      {
        id: "shop-1",
        domain: "d1.ge",
        status: "misconfigured",
        message: BROKEN.message,
        checkedAt: NOW.toISOString(),
      },
      {
        id: "shop-2",
        domain: "d2.ge",
        status: "verified",
        message: null,
        checkedAt: NOW.toISOString(),
      },
    ]);
    expect(r).toEqual({ checked: 2, changed: 2, failed: 0 });
    expect(h.errors.some((e) => e.includes("ALERT") && e.includes("d1.ge"))).toBe(true);
  });

  it("does nothing (and logs nothing alarming) without a configured provider", async () => {
    const h = harness([row(1)], async () => OK, { providerThrows: true });
    expect(await refreshStaleDomains(NOW, {}, h.deps)).toEqual({
      checked: 0,
      changed: 0,
      failed: 0,
    });
    expect(h.saved).toEqual([]);
    expect(h.loads).toEqual([]);
  });

  it("logs provider errors per domain, leaves that row untouched and continues", async () => {
    const h = harness([row(1), row(2)], async (d) => {
      if (d === "d1.ge") throw new DomainProviderError("provider_error", "Vercel API timed out");
      return OK;
    });
    const r = await refreshStaleDomains(NOW, {}, h.deps);
    expect(h.saved.map((s) => s.id)).toEqual(["shop-2"]);
    expect(r).toEqual({ checked: 1, changed: 0, failed: 1 });
    expect(h.errors.join("\n")).toMatch(/d1\.ge/);
  });

  it("times out a hanging provider call and stops starting new checks after the budget", async () => {
    const hang = harness([row(1), row(2)], () => new Promise<ProviderDomainState>(() => {}));
    const r = await refreshStaleDomains(NOW, { perDomainTimeoutMs: 10 }, hang.deps);
    expect(r).toEqual({ checked: 0, changed: 0, failed: 2 });

    let t = 0;
    const budget = harness([row(1), row(2), row(3)], async () => OK, {
      elapsed: () => (t += 6000),
    });
    const r2 = await refreshStaleDomains(NOW, { budgetMs: 10_000 }, budget.deps);
    expect(r2.checked).toBe(1);
  });

  it("never throws when loading fails", async () => {
    const h = harness([], async () => OK);
    h.deps.loadStale = async () => {
      throw new Error("db down");
    };
    expect(await refreshStaleDomains(NOW, {}, h.deps)).toEqual({
      checked: 0,
      changed: 0,
      failed: 0,
    });
    expect(h.errors.join("\n")).toMatch(/db down/);
  });
});
