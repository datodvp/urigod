import "server-only";
import type { DomainStatus } from "@/lib/admin-contract";

/**
 * Stored status after asking the provider (pure):
 *   verified + DNS configured            → "verified"
 *   not OK, and it was verified before   → "misconfigured" (it worked and broke:
 *                                          links fall back to the slug URL)
 *   not OK otherwise                     → "pending" (setup not finished yet)
 * A freshly added domain is always stored as "pending".
 */
export function nextDomainStatus(
  previous: DomainStatus | null,
  state: { verified: boolean; misconfigured: boolean },
): DomainStatus {
  if (state.verified && !state.misconfigured) return "verified";
  if (previous === "verified" || previous === "misconfigured") return "misconfigured";
  return "pending";
}
