import "server-only";
import { serverEnv } from "../env";
import { LocalDomainProvider } from "./local";
import { DomainProviderError, type DomainProvider } from "./types";
import { VercelDomainProvider } from "./vercel";

export { DomainProviderError } from "./types";
export type { DomainProvider, ProviderDomainState } from "./types";

const g = globalThis as typeof globalThis & { __urigodLocalDomains?: Map<string, number> };

/**
 * Chooses the domain provider (pure apart from the shared local state):
 *   VERCEL_TOKEN + VERCEL_PROJECT_ID set → VercelDomainProvider (VERCEL_TEAM_ID optional)
 *   neither set, not production          → LocalDomainProvider (simulation)
 *   otherwise (production without both, or only one of them set)
 *                                        → throws DomainProviderError("provider_unavailable")
 * The env schema never fails on these variables (an optional feature must not
 * take the site down); only the domain actions report the problem.
 */
export function domainProviderFor(env: {
  VERCEL_TOKEN?: string;
  VERCEL_PROJECT_ID?: string;
  VERCEL_TEAM_ID?: string;
  NODE_ENV?: string;
}): DomainProvider {
  const token = env.VERCEL_TOKEN;
  const projectId = env.VERCEL_PROJECT_ID;
  if (token && projectId) {
    return new VercelDomainProvider({ token, projectId, teamId: env.VERCEL_TEAM_ID });
  }
  if (!token && !projectId && env.NODE_ENV !== "production") {
    g.__urigodLocalDomains ??= new Map();
    return new LocalDomainProvider(g.__urigodLocalDomains);
  }
  throw new DomainProviderError(
    "provider_unavailable",
    "domain provider not configured: set VERCEL_TOKEN and VERCEL_PROJECT_ID",
  );
}

/** The provider for this deployment (see domainProviderFor). */
export function getDomainProvider(): DomainProvider {
  return domainProviderFor(serverEnv());
}
