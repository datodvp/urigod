/**
 * Custom domain helpers (pure, client and server).
 *
 * normalizeCustomDomain turns what an admin pastes ("https://www.MadMen.ge/x")
 * into the stored form ("madmen.ge"): the value of shops.custom_domain, which
 * classifyHost() (src/lib/hosts.ts) compares with the request Host after
 * stripping "www." the same way.
 */
import type { DnsRecord } from "./admin-contract";

/** Vercel's documented defaults; the Vercel provider prefers the values its API recommends. */
export const VERCEL_A_RECORD = "76.76.21.21";
export const VERCEL_CNAME_RECORD = "cname.vercel-dns.com";

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Hosting-provider domains no shop may claim (with all subdomains). */
export const ALWAYS_BLOCKED: readonly string[] = ["vercel.app", "vercel.com"];

export type NormalizedDomain = { ok: true; domain: string } | { ok: false };

/**
 * Normalizes and validates a custom domain:
 *   - trims, lowercases, strips scheme, path/query/fragment, port, one trailing
 *     dot and one leading "www.";
 *   - ASCII only: internationalized names must be entered as punycode (xn--…);
 *   - at least two labels, each 1–63 chars of a-z0-9- (no edge dash), ≤ 253
 *     total, TLD starts with a letter (so no IPv4; same as the DB CHECK
 *     shops_custom_domain_shape); no IPv6, userinfo or "_";
 *   - not localhost / *.localhost; not rootDomain, the hosting provider's own
 *     domains (ALWAYS_BLOCKED: vercel.app, vercel.com) or `platformDomains`
 *     (env PLATFORM_DOMAINS), nor any subdomain of them: those are platform
 *     hosts (landing, app., admin., slug sites, deployment URLs) that a shop
 *     must never claim.
 */
export function normalizeCustomDomain(
  raw: string,
  rootDomain: string,
  platformDomains: readonly string[] = [],
): NormalizedDomain {
  const fail = { ok: false } as const;
  let d = raw.trim().toLowerCase();
  d = d.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  d = d.split(/[/?#]/, 1)[0] ?? "";
  if (d.includes("@") || d.startsWith("[")) return fail;
  d = d.replace(/:\d{1,5}$/, "");
  if (d.includes(":")) return fail;
  if (d.endsWith(".")) d = d.slice(0, -1);
  if (d.startsWith("www.")) d = d.slice(4);
  if (d.startsWith("www.")) return fail; // DB CHECK: never a leading www.

  if (d.length === 0 || d.length > 253) return fail;
  const labels = d.split(".");
  if (labels.length < 2) return fail;
  if (!labels.every((l) => LABEL_RE.test(l))) return fail;
  if (!/^[a-z]/.test(labels[labels.length - 1]!)) return fail;

  if (d === "localhost" || d.endsWith(".localhost")) return fail;
  for (const blocked of [rootDomain, ...ALWAYS_BLOCKED, ...platformDomains]) {
    const b = blocked.trim().toLowerCase().replace(/\.$/, "");
    if (b && (d === b || d.endsWith(`.${b}`))) return fail;
  }

  return { ok: true, domain: d };
}

/**
 * Second-level suffixes under which names are registered (madmen.com.ge).
 * A small heuristic for the local provider and as a fallback; the Vercel API
 * returns the real apexName.
 */
const MULTI_PART_SUFFIXES = new Set([
  "com.ge",
  "edu.ge",
  "gov.ge",
  "org.ge",
  "mil.ge",
  "net.ge",
  "pvt.ge",
  "school.ge",
  "co.uk",
  "org.uk",
  "com.tr",
  "com.ua",
]);

/** Registrable ("apex") domain of a normalized domain. */
export function apexOf(domain: string): string {
  const labels = domain.split(".");
  const lastTwo = labels.slice(-2).join(".");
  const n = MULTI_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.slice(-n).join(".");
}

/**
 * The records the shop must create at its DNS provider to point the domain at
 * the hosting (Vercel):
 *   apex       → A @ {a}  and  CNAME www {cname} (www redirects to the apex)
 *   subdomain  → CNAME {name relative to the apex} {cname}
 */
export function expectedDnsRecords(
  domain: string,
  apex: string,
  recommended: { a?: string; cname?: string } = {},
): DnsRecord[] {
  const a = recommended.a ?? VERCEL_A_RECORD;
  const cname = recommended.cname ?? VERCEL_CNAME_RECORD;
  if (domain === apex) {
    return [
      { type: "A", name: "@", value: a },
      { type: "CNAME", name: "www", value: cname },
    ];
  }
  const name = domain.endsWith(`.${apex}`) ? domain.slice(0, -(apex.length + 1)) : domain;
  return [{ type: "CNAME", name, value: cname }];
}

/**
 * Ancestors of a normalized domain with at least two labels, nearest first:
 * "a.b.madmen.ge" → ["b.madmen.ge", "madmen.ge"]. Used to refuse a domain
 * that is a subdomain of another shop's custom domain.
 */
export function parentDomains(domain: string): string[] {
  const labels = domain.split(".");
  const out: string[] = [];
  for (let i = 1; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}
