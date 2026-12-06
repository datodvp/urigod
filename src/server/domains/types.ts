import "server-only";
import type { DnsRecord, DomainError, DomainStatus } from "@/lib/admin-contract";

/** What the hosting provider currently says about one custom domain. */
export interface ProviderDomainState {
  /** Ownership verified by the provider (no TXT challenge pending). */
  verified: boolean;
  /** DNS does not point at the provider (yet). */
  misconfigured: boolean;
  /** Records the shop must still create; empty when verified and configured. */
  records: DnsRecord[];
  /** Short English hint for the admin, or null. */
  message: string | null;
}

/**
 * Attaches custom domains to the hosting project (Vercel in production, a
 * simulation in development). Domains are already normalized
 * (src/lib/domain.ts#normalizeCustomDomain): lowercase apex or subdomain,
 * never "www.". Implementations add/remove "www.{domain}" themselves for apex
 * domains. Errors are DomainProviderError.
 */
export interface DomainProvider {
  readonly name: "vercel" | "local";
  /** Adds the domain (idempotent if it is already on our project). */
  add(domain: string): Promise<ProviderDomainState>;
  /** Asks the provider again (may trigger its verification check). */
  get(domain: string): Promise<ProviderDomainState>;
  /** Removes the domain (and its www alias); missing is fine. */
  remove(domain: string): Promise<void>;
  /** The DNS records to show without calling the provider (page loads). */
  expectedRecords(domain: string): DnsRecord[];
}

export class DomainProviderError extends Error {
  constructor(
    readonly code: DomainError,
    message: string,
  ) {
    super(message);
    this.name = "DomainProviderError";
  }
}

export type { DnsRecord, DomainError, DomainStatus };
