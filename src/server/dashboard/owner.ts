import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { DomainStatus } from "@/lib/admin-contract";
import type { OwnerShop } from "@/lib/dashboard-contract";
import { userDb } from "../db/server";
import { serverEnv } from "../env";
import { shopSiteUrl } from "./site-url";

export interface Owner {
  userId: string;
  email: string | null;
  shop: OwnerShop;
}

interface ShopRow {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  status: "active" | "inactive";
  custom_domain: string | null;
  custom_domain_status: DomainStatus | null;
}

/**
 * The signed-in shop owner and their shop, or null.
 *
 * - The user is verified server-side with auth.getClaims() (JWT signature
 *   checked against the project's keys, or a call to the Auth server for
 *   symmetric keys); unverified cookie content is never trusted.
 * - The shop comes from shop_members (role 'owner'), read with the user's own
 *   RLS client. If the user owns several shops, the oldest membership wins
 *   (v1 has no shop switcher).
 * - Deduplicated per request with React `cache`.
 */
export const getOwner = cache(async (): Promise<Owner | null> => {
  const db = await userDb();
  const { data: auth, error: authError } = await db.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (authError || !userId) return null;

  const { data: member, error: memberError } = await db
    .from("shop_members")
    .select("shop_id")
    .eq("user_id", userId)
    .eq("role", "owner")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle<{ shop_id: string }>();
  if (memberError) throw memberError;
  if (!member) return null;

  const { data: shop, error: shopError } = await db
    .from("shops")
    .select("id, name, slug, logo_url, status, custom_domain, custom_domain_status")
    .eq("id", member.shop_id)
    .maybeSingle<ShopRow>();
  if (shopError) throw shopError;
  if (!shop) return null;

  const env = serverEnv();
  const requestHost = (await headers()).get("host");
  return {
    userId,
    email: typeof auth.claims.email === "string" ? auth.claims.email : null,
    shop: {
      id: shop.id,
      name: shop.name,
      slug: shop.slug,
      logoUrl: shop.logo_url,
      status: shop.status,
      siteUrl: shopSiteUrl(
        {
          slug: shop.slug,
          customDomain: shop.custom_domain,
          domainStatus: shop.custom_domain_status,
        },
        {
          rootDomain: env.ROOT_DOMAIN,
          requestHost,
          development: env.NODE_ENV !== "production",
        },
      ),
    },
  };
});

/**
 * For dashboard pages and layouts: the owner, or a redirect to /login.
 * Server Actions use getOwner() and return "unauthorized" instead.
 */
export async function requireOwner(): Promise<Owner> {
  const owner = await getOwner();
  if (!owner) redirect("/login");
  return owner;
}
