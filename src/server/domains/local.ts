import "server-only";
import { apexOf, expectedDnsRecords } from "@/lib/domain";
import {
  DomainProviderError,
  type DnsRecord,
  type DomainProvider,
  type ProviderDomainState,
} from "./types";

/**
 * Development stand-in for the Vercel provider (used when VERCEL_TOKEN /
 * VERCEL_PROJECT_ID are unset outside production). It is a SIMULATION: no
 * DNS lookup, no network.
 *
 *   add          → pending (records shown like Vercel's)
 *   1st refresh  → still pending
 *   2nd refresh  → verified (and every refresh after that)
 *   remove       → forgotten (next add starts over)
 *
 * Domains whose first label is "taken" or "fail" (taken.test, fail.test)
 * make add() throw domain_taken / provider_error, so the UI's error states
 * can be tried. Refresh counts live in memory (globalThis, survives hot
 * reload; a server restart resets them, which just means two more refreshes).
 */
export class LocalDomainProvider implements DomainProvider {
  readonly name = "local" as const;

  constructor(private readonly refreshes: Map<string, number>) {}

  private pending(domain: string): ProviderDomainState {
    return {
      verified: false,
      misconfigured: true,
      records: this.expectedRecords(domain),
      message: "Local simulation: verified on the second check.",
    };
  }

  async add(domain: string): Promise<ProviderDomainState> {
    const first = domain.split(".")[0];
    if (first === "taken") {
      throw new DomainProviderError("domain_taken", "Local simulation: domain is taken");
    }
    if (first === "fail") {
      throw new DomainProviderError("provider_error", "Local simulation: provider error");
    }
    this.refreshes.set(domain, 0);
    return this.pending(domain);
  }

  async get(domain: string): Promise<ProviderDomainState> {
    const n = (this.refreshes.get(domain) ?? 0) + 1;
    this.refreshes.set(domain, n);
    if (n < 2) return this.pending(domain);
    return { verified: true, misconfigured: false, records: [], message: null };
  }

  async remove(domain: string): Promise<void> {
    this.refreshes.delete(domain);
  }

  expectedRecords(domain: string): DnsRecord[] {
    return expectedDnsRecords(domain, apexOf(domain));
  }
}
