import "server-only";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { routeHostMatches } from "@/lib/hosts";
import { clientIpFrom } from "./client-ip";
import { resolveShopByHost, type PublicShop } from "./shops";

/**
 * The shop served on this request's Host, resolved by the server (never from
 * client input), plus the client IP for rate limiting.
 */
export async function requestContext(): Promise<{ shop: PublicShop | null; ip: string | null }> {
  const h = await headers();
  const host = h.get("host");
  const shop = host ? await resolveShopByHost(host) : null;
  return { shop, ip: clientIpFrom(h) };
}

/**
 * The shop for a page under /s/[host], or notFound(). The shop always comes
 * from the real Host header; the [host] route param must name the same host.
 * The proxy matcher skips paths that look like static files (*.png …), so
 * /s/{otherhost}/… can reach these pages without a rewrite; this check stops
 * one shop's pages being served on another host.
 */
export async function shopForPage(paramsHost: string): Promise<PublicShop> {
  const host = (await headers()).get("host");
  if (!host || !routeHostMatches(paramsHost, host)) notFound();
  const shop = await resolveShopByHost(host);
  if (!shop) notFound();
  return shop;
}
