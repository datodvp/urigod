import "server-only";
import { apexOf, expectedDnsRecords } from "@/lib/domain";
import {
  DomainProviderError,
  type DnsRecord,
  type DomainProvider,
  type ProviderDomainState,
} from "./types";

/**
 * Custom domains on a Vercel project through the Vercel REST API (plain
 * fetch, no SDK):
 *
 *   add     POST   /v10/projects/{projectId}/domains            { name }
 *           POST   /v10/projects/{projectId}/domains            { name: "www.{apex}", redirect: apex, redirectStatusCode: 308 }   (apex only)
 *   get     GET    /v9/projects/{projectId}/domains/{name}      → verified, verification[] (TXT challenges)
 *           POST   /v9/projects/{projectId}/domains/{name}/verify   (only while unverified; failure ignored)
 *           GET    /v6/domains/{name}/config                    → misconfigured, recommendedIPv4 / recommendedCNAME
 *   remove  DELETE /v9/projects/{projectId}/domains/www.{name}, then {name} (404 ignored)
 *
 * `?teamId=` is appended when the project belongs to a team. HTTPS
 * certificates are issued by Vercel automatically once DNS points to it.
 *
 * Errors → DomainProviderError:
 *   401/403, 404 on a project call (wrong project id) → provider_unavailable
 *   409 (domain used by another project/account)       → domain_taken
 *   400 invalid_domain                                 → invalid_domain
 *   network error, timeout, 429, 5xx, anything else   → provider_error
 * The token is only sent in the Authorization header and never appears in
 * error messages.
 */

export interface VercelConfig {
  token: string;
  projectId: string;
  teamId?: string;
  fetch?: typeof fetch;
  /** Per request. Default 8 s (Server Actions must stay well inside their time limit). */
  timeoutMs?: number;
  baseUrl?: string;
}

interface ApiResult {
  status: number;
  body: unknown;
}

interface ProjectDomain {
  name?: string;
  apexName?: string;
  verified?: boolean;
  verification?: { type?: string; domain?: string; value?: string }[];
}

interface DomainConfig {
  misconfigured?: boolean;
  recommendedIPv4?: { rank?: number; value?: string[] }[];
  recommendedCNAME?: { rank?: number; value?: string }[];
}

const MSG_TXT =
  "Add the TXT record to prove ownership (the domain is used in another Vercel account), then check again.";
const MSG_DNS =
  "DNS records are not set yet or point elsewhere. Changes can take up to 48 hours to apply.";
const MSG_GONE = "The domain is not on the hosting project. Remove it and add it again.";

function errorInfo(body: unknown): { code: string; message: string } {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  return {
    code: typeof err?.code === "string" ? err.code : "",
    message: typeof err?.message === "string" ? err.message.slice(0, 200) : "",
  };
}

/** "_vercel.madmen.ge" relative to "madmen.ge" → "_vercel"; the apex itself → "@". */
function relativeName(fqdn: string, apex: string): string {
  const name = fqdn.replace(/\.$/, "").toLowerCase();
  if (name === apex) return "@";
  return name.endsWith(`.${apex}`) ? name.slice(0, -(apex.length + 1)) : name;
}

function bestRanked<T extends { rank?: number }>(list: T[] | undefined): T | undefined {
  return [...(list ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
}

export class VercelDomainProvider implements DomainProvider {
  readonly name = "vercel" as const;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly baseUrl: string;

  constructor(private readonly config: VercelConfig) {
    this.fetchImpl = config.fetch ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 8_000;
    this.baseUrl = config.baseUrl ?? "https://api.vercel.com";
  }

  private projectPath(suffix = ""): string {
    return `/projects/${encodeURIComponent(this.config.projectId)}/domains${suffix}`;
  }

  private async call(method: string, path: string, body?: unknown): Promise<ApiResult> {
    const url = new URL(path, this.baseUrl);
    if (this.config.teamId) url.searchParams.set("teamId", this.config.teamId);
    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), {
        method,
        headers: {
          authorization: `Bearer ${this.config.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      throw new DomainProviderError(
        "provider_error",
        timeout
          ? `Vercel API timed out (${method} ${url.pathname})`
          : `Vercel API unreachable (${method} ${url.pathname})`,
      );
    }
    let parsed: unknown = null;
    try {
      const text = await res.text();
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return { status: res.status, body: parsed };
  }

  /** Maps a non-2xx answer to the error the admin sees. */
  private fail(result: ApiResult, what: string): never {
    const { code, message } = errorInfo(result.body);
    const detail = `Vercel ${what}: HTTP ${result.status}${code ? ` ${code}` : ""}${message ? ` (${message})` : ""}`;
    if (result.status === 401 || result.status === 403) {
      throw new DomainProviderError("provider_unavailable", detail);
    }
    if (result.status === 404) throw new DomainProviderError("provider_unavailable", detail);
    if (result.status === 409) throw new DomainProviderError("domain_taken", detail);
    if (result.status === 400 && code === "invalid_domain") {
      throw new DomainProviderError("invalid_domain", detail);
    }
    throw new DomainProviderError("provider_error", detail);
  }

  /** GET the project domain; null when it is not on the project. */
  private async projectDomain(name: string): Promise<ProjectDomain | null> {
    const r = await this.call("GET", `/v9${this.projectPath(`/${encodeURIComponent(name)}`)}`);
    if (r.status === 404) return null;
    if (r.status >= 300) this.fail(r, "get domain");
    return (r.body ?? {}) as ProjectDomain;
  }

  /** POST a project domain; a 409 for a name already on THIS project counts as success. */
  private async addName(body: Record<string, unknown>): Promise<ProjectDomain> {
    const r = await this.call("POST", `/v10${this.projectPath()}`, body);
    if (r.status < 300) return (r.body ?? {}) as ProjectDomain;
    if (r.status === 409) {
      const existing = await this.projectDomain(String(body.name));
      if (existing) return existing;
    }
    this.fail(r, "add domain");
  }

  private async deleteName(name: string): Promise<void> {
    const r = await this.call("DELETE", `/v9${this.projectPath(`/${encodeURIComponent(name)}`)}`);
    if (r.status < 300 || r.status === 404) return;
    this.fail(r, "remove domain");
  }

  async add(domain: string): Promise<ProviderDomainState> {
    const added = await this.addName({ name: domain });
    const apex = added.apexName ?? apexOf(domain);
    if (apex === domain) {
      try {
        await this.addName({ name: `www.${domain}`, redirect: domain, redirectStatusCode: 308 });
      } catch (e) {
        // Don't leave a half-configured apex behind; best effort.
        await this.deleteName(domain).catch(() => undefined);
        throw e;
      }
    }
    return this.get(domain);
  }

  async get(domain: string): Promise<ProviderDomainState> {
    let pd = await this.projectDomain(domain);
    if (!pd) {
      return {
        verified: false,
        misconfigured: true,
        records: this.expectedRecords(domain),
        message: MSG_GONE,
      };
    }
    if (pd.verified !== true) {
      const v = await this.call(
        "POST",
        `/v9${this.projectPath(`/${encodeURIComponent(domain)}/verify`)}`,
      );
      if (v.status < 300 && v.body) pd = { ...pd, ...(v.body as ProjectDomain) };
    }
    const apex = pd.apexName ?? apexOf(domain);
    const verified = pd.verified === true;

    const c = await this.call("GET", `/v6/domains/${encodeURIComponent(domain)}/config`);
    if (c.status >= 300) this.fail(c, "domain config");
    const cfg = (c.body ?? {}) as DomainConfig;
    const misconfigured = cfg.misconfigured !== false;

    const records: DnsRecord[] = [];
    if (misconfigured) {
      const a = bestRanked(cfg.recommendedIPv4)?.value?.[0];
      const cname = bestRanked(cfg.recommendedCNAME)?.value?.replace(/\.$/, "");
      records.push(...expectedDnsRecords(domain, apex, { a, cname }));
    }
    if (!verified) {
      for (const v of pd.verification ?? []) {
        if (v.type === "TXT" && v.domain && v.value) {
          records.push({ type: "TXT", name: relativeName(v.domain, apex), value: v.value });
        }
      }
    }
    return {
      verified,
      misconfigured,
      records,
      message: !verified ? MSG_TXT : misconfigured ? MSG_DNS : null,
    };
  }

  async remove(domain: string): Promise<void> {
    await this.deleteName(`www.${domain}`);
    await this.deleteName(domain);
  }

  expectedRecords(domain: string): DnsRecord[] {
    return expectedDnsRecords(domain, apexOf(domain));
  }
}
