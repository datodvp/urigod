import "server-only";
import type { DomainStatus } from "@/lib/admin-contract";

/** A valid TCP port as a string, or null. */
function validPort(raw: string): string | null {
  return /^\d{1,5}$/.test(raw) && +raw >= 1 && +raw <= 65535 ? String(+raw) : null;
}

/** Port of a Host header value ("app.localhost:3000" → "3000"), or "". */
function hostPort(host: string | null | undefined): string {
  return /:(\d{1,5})$/.exec(host ?? "")?.[1] ?? "";
}

/**
 * Public booking-site URL of a shop (pure). Used by the dashboard ("open my
 * site"), the super admin (shop list) and the reminder job (the cancel link
 * in the SMS).
 *
 *   verified custom domain → https://{custom_domain}
 *   production             → https://{slug}.{ROOT_DOMAIN}
 *   development            → http://{slug}.{ROOT_DOMAIN}{:port}
 *
 * A custom domain is used ONLY when its status is "verified" (M5 security
 * review): a pending or misconfigured domain may not reach us yet, or may
 * point somewhere else, so links built from it would be dead or, worse, lead
 * customers (and cancel tokens) to a third party. The custom host itself is
 * still accepted by resolveShopByHost regardless of status (DNS must point to
 * us for a request to arrive at all).
 *
 * The dev port is `env.port` when given (the reminder job passes APP_PORT,
 * since it has no browser request), else the port of `env.requestHost` (the
 * dashboard's own Host header, app.localhost:3000 → :3000): shop and
 * dashboard hosts are always served by the same Next server. Invalid ports
 * are ignored.
 */
export function shopSiteUrl(
  shop: { slug: string; customDomain: string | null; domainStatus: DomainStatus | null },
  env: {
    rootDomain: string;
    development: boolean;
    requestHost?: string | null;
    port?: string | number | null;
  },
): string {
  if (shop.customDomain && shop.domainStatus === "verified") {
    return `https://${shop.customDomain}`;
  }
  if (!env.development) return `https://${shop.slug}.${env.rootDomain}`;
  const raw = env.port !== undefined ? String(env.port ?? "") : hostPort(env.requestHost);
  const port = validPort(raw);
  return `http://${shop.slug}.${env.rootDomain}${port ? `:${port}` : ""}`;
}

/**
 * Base URL of the owner dashboard (pure), used for owner invite / password
 * links built by the super admin:
 *
 *   production  → https://app.{ROOT_DOMAIN}
 *   development → http://app.{ROOT_DOMAIN}{:port}
 *
 * The dev port is the port of `env.requestHost` (the admin's own Host header;
 * admin and app hosts are served by the same Next server), else `env.port`
 * (APP_PORT). Invalid ports are ignored.
 */
export function dashboardAppUrl(env: {
  rootDomain: string;
  development: boolean;
  requestHost?: string | null;
  port?: string | number | null;
}): string {
  if (!env.development) return `https://app.${env.rootDomain}`;
  const port = validPort(hostPort(env.requestHost)) ?? validPort(String(env.port ?? ""));
  return `http://app.${env.rootDomain}${port ? `:${port}` : ""}`;
}
