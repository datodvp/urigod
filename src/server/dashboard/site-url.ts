import "server-only";

/**
 * Public booking-site URL of a shop, shown in the dashboard ("open my site").
 *
 *   custom domain        → https://{custom_domain}
 *   production           → https://{slug}.{ROOT_DOMAIN}
 *   development          → http://{slug}.{ROOT_DOMAIN}{:port of the dashboard request}
 *
 * The dev port is taken from the dashboard's own Host header (app.localhost:3000
 * → :3000), so no extra env var is needed: shop and dashboard hosts are always
 * served by the same Next server.
 */
export function shopSiteUrl(
  shop: { slug: string; customDomain: string | null },
  env: { rootDomain: string; requestHost: string | null; development: boolean },
): string {
  if (shop.customDomain) return `https://${shop.customDomain}`;
  if (!env.development) return `https://${shop.slug}.${env.rootDomain}`;
  const port = /:(\d{1,5})$/.exec(env.requestHost ?? "")?.[1];
  return `http://${shop.slug}.${env.rootDomain}${port ? `:${port}` : ""}`;
}
