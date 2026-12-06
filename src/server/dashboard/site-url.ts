import "server-only";

/**
 * Public booking-site URL of a shop (pure). Used by the dashboard ("open my
 * site") and by the reminder job (the cancel link in the SMS).
 *
 *   custom domain        → https://{custom_domain}
 *   production           → https://{slug}.{ROOT_DOMAIN}
 *   development          → http://{slug}.{ROOT_DOMAIN}{:port}
 *
 * The dev port is `env.port` when given (the reminder job passes APP_PORT,
 * since it has no browser request), else the port of `env.requestHost` (the
 * dashboard's own Host header, app.localhost:3000 → :3000): shop and
 * dashboard hosts are always served by the same Next server. Invalid ports
 * are ignored.
 */
export function shopSiteUrl(
  shop: { slug: string; customDomain: string | null },
  env: {
    rootDomain: string;
    development: boolean;
    requestHost?: string | null;
    port?: string | number | null;
  },
): string {
  if (shop.customDomain) return `https://${shop.customDomain}`;
  if (!env.development) return `https://${shop.slug}.${env.rootDomain}`;
  const raw =
    env.port !== undefined
      ? String(env.port ?? "")
      : (/:(\d{1,5})$/.exec(env.requestHost ?? "")?.[1] ?? "");
  const port = /^\d{1,5}$/.test(raw) && +raw >= 1 && +raw <= 65535 ? String(+raw) : null;
  return `http://${shop.slug}.${env.rootDomain}${port ? `:${port}` : ""}`;
}
