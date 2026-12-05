import "server-only";
import { cache } from "react";
import { classifyHost } from "@/lib/hosts";
import { shopSettingsSchema, type ShopSettings } from "@/lib/shop-settings";
import { adminDb } from "./db/admin";
import { serverEnv } from "./env";

export interface PublicShop {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  address: string | null;
  phone: string | null;
  settings: ShopSettings;
}

const SHOP_COLUMNS = "id, name, slug, logo_url, address, phone, settings";

interface ShopRow {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  address: string | null;
  phone: string | null;
  settings: unknown;
}

function toPublicShop(row: ShopRow): PublicShop {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logoUrl: row.logo_url,
    address: row.address,
    phone: row.phone,
    settings: shopSettingsSchema.parse(row.settings),
  };
}

/**
 * The active shop served on this host, or null (→ 404). Deduplicated per
 * request with React `cache`.
 */
export const resolveShopByHost = cache(async (host: string): Promise<PublicShop | null> => {
  const target = classifyHost(host, serverEnv().ROOT_DOMAIN);
  if (target.kind !== "site") return null;

  let query = adminDb().from("shops").select(SHOP_COLUMNS).eq("status", "active");
  if ("slug" in target.lookup) {
    if (!target.lookup.slug) return null;
    query = query.eq("slug", target.lookup.slug);
  } else {
    query = query.eq("custom_domain", target.lookup.domain);
  }

  const { data, error } = await query.maybeSingle<ShopRow>();
  if (error) throw error;
  return data ? toPublicShop(data) : null;
});

export async function getActiveShopById(shopId: string): Promise<PublicShop | null> {
  const { data, error } = await adminDb()
    .from("shops")
    .select(SHOP_COLUMNS)
    .eq("id", shopId)
    .eq("status", "active")
    .maybeSingle<ShopRow>();
  if (error) throw error;
  return data ? toPublicShop(data) : null;
}
