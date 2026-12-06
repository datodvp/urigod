import "server-only";
import { headers } from "next/headers";
import type { DomainStatus, ShopStatus } from "@/lib/admin-contract";
import { dashboardAppUrl, shopSiteUrl } from "../dashboard/site-url";
import { adminDb } from "../db/admin";
import { serverEnv } from "../env";

/* Shared rows and helpers of the super admin layer (service role, after the admin check). */

export interface ShopRow {
  id: string;
  name: string;
  slug: string;
  status: ShopStatus;
  created_at: string;
  custom_domain: string | null;
  custom_domain_status: DomainStatus | null;
  custom_domain_checked_at: string | null;
  custom_domain_message: string | null;
}

export const SHOP_ROW_COLUMNS =
  "id, name, slug, status, created_at, custom_domain, custom_domain_status, custom_domain_checked_at, custom_domain_message";

export interface OwnerRow {
  shop_id: string;
  user_id: string;
  email: string | null;
  last_sign_in_at: string | null;
  password_set: boolean;
}

/** Request-derived URLs for the admin (dev ports follow the admin's own Host). */
export async function adminUrls(): Promise<{
  appUrl: string;
  siteUrl: (shop: ShopRow) => string;
}> {
  const env = serverEnv();
  const requestHost = (await headers()).get("host");
  const site = { rootDomain: env.ROOT_DOMAIN, development: env.NODE_ENV !== "production" };
  return {
    appUrl: dashboardAppUrl({ ...site, requestHost, port: env.APP_PORT }),
    siteUrl: (shop) =>
      shopSiteUrl(
        {
          slug: shop.slug,
          customDomain: shop.custom_domain,
          domainStatus: shop.custom_domain_status,
        },
        { ...site, requestHost },
      ),
  };
}

export async function fetchShopOwners(shopId: string | null): Promise<OwnerRow[]> {
  const { data, error } = await adminDb().rpc("admin_shop_owners", { p_shop_id: shopId });
  if (error) throw error;
  return (data ?? []) as OwnerRow[];
}
