/**
 * Host classification shared by the proxy (routing) and the server (shop
 * lookup). Pure: no I/O, safe to import anywhere.
 *
 *   urigod.ge, www.urigod.ge  → landing
 *   app.urigod.ge             → dashboard
 *   admin.urigod.ge           → super admin
 *   {slug}.urigod.ge          → shop booking site (by slug)
 *   anything else             → shop booking site (by custom domain)
 *
 * Locally ROOT_DOMAIN=localhost, so demo.localhost:3000, app.localhost:3000 …
 */

export type HostTarget =
  | { kind: "landing" }
  | { kind: "app" }
  | { kind: "admin" }
  | { kind: "site"; lookup: { slug: string } | { domain: string } };

/** Lowercase, drop port and trailing dot. */
export function normalizeHost(host: string): string {
  let h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h; // IPv6 literal; never a shop
  h = h.replace(/:\d+$/, "").replace(/\.$/, "");
  return h;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export function classifyHost(rawHost: string | null | undefined, rootDomain: string): HostTarget {
  const host = normalizeHost(rawHost ?? "");
  const root = normalizeHost(rootDomain);

  if (host === "" || host === root || host === `www.${root}`) return { kind: "landing" };
  if (host === `app.${root}`) return { kind: "app" };
  if (host === `admin.${root}`) return { kind: "admin" };

  if (host.endsWith(`.${root}`)) {
    const label = host.slice(0, -(root.length + 1));
    // Only one label deep, e.g. madmen.urigod.ge (not a.b.urigod.ge).
    return { kind: "site", lookup: { slug: SLUG_RE.test(label) ? label : "" } };
  }

  // Custom domain; www.madmen.ge and madmen.ge are the same shop.
  return { kind: "site", lookup: { domain: host.replace(/^www\./, "") } };
}

/**
 * True when the host segment of an internal /s/{host} URL (still
 * URL-encoded, as in route params) names the same host as the real request
 * Host header. Guards the internal route tree against direct requests such as
 * localhost:3000/s/othershop.urigod.ge/c/x.png that skip the proxy rewrite.
 */
export function routeHostMatches(encodedParamHost: string, requestHost: string | null): boolean {
  if (!requestHost) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(encodedParamHost);
  } catch {
    return false;
  }
  const a = normalizeHost(decoded);
  return a !== "" && a === normalizeHost(requestHost);
}
