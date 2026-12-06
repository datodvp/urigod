import "server-only";
import type {
  ActionResult,
  AdminShopDetail,
  AdminShopRow,
  CreateShopResult,
  DomainInfo,
  ShopStatus,
} from "@/lib/admin-contract";
import { apexOf, expectedDnsRecords } from "@/lib/domain";
import { slugProblem } from "@/lib/slug";
import { isCheckViolation, isUniqueViolation, logActionError } from "../dashboard/db-errors";
import { adminDb } from "../db/admin";
import { getDomainProvider } from "../domains";
import { fail } from "./action";
import { requirePlatformAdmin } from "./admin";
import { inviteOwner } from "./owners";
import { SHOP_ROW_COLUMNS, adminUrls, fetchShopOwners, type OwnerRow, type ShopRow } from "./rows";

/*
 * Super admin: shop list, shop detail, create shop, shop status.
 * Every function here runs AFTER the platform-admin check (page loaders call
 * requirePlatformAdmin themselves; mutations run inside adminAction) and uses
 * the service-role client, since the admin works across shops.
 */

interface OverviewRow {
  shop_id: string;
  total: number | string;
  last_30_days: number | string;
  upcoming: number | string;
}

async function fetchOverview(): Promise<Map<string, AdminShopRow["bookings"]>> {
  const { data, error } = await adminDb().rpc("admin_shop_overview");
  if (error) throw error;
  return new Map(
    ((data ?? []) as OverviewRow[]).map((r) => [
      r.shop_id,
      { total: Number(r.total), last30Days: Number(r.last_30_days), upcoming: Number(r.upcoming) },
    ]),
  );
}

function toRow(
  shop: ShopRow,
  bookings: AdminShopRow["bookings"] | undefined,
  owners: OwnerRow[],
  siteUrl: string,
): AdminShopRow {
  return {
    id: shop.id,
    name: shop.name,
    slug: shop.slug,
    status: shop.status,
    createdAt: shop.created_at,
    customDomain: shop.custom_domain,
    domainStatus: shop.custom_domain_status,
    ownerEmails: owners.map((o) => o.email ?? "").filter(Boolean),
    bookings: bookings ?? { total: 0, last30Days: 0, upcoming: 0 },
    siteUrl,
  };
}

/** DomainInfo from the stored columns (no provider call on page loads). */
export function storedDomainInfo(shop: ShopRow): DomainInfo | null {
  if (!shop.custom_domain || !shop.custom_domain_status) return null;
  const domain = shop.custom_domain;
  let records: DomainInfo["records"] = [];
  if (shop.custom_domain_status !== "verified") {
    try {
      records = getDomainProvider().expectedRecords(domain);
    } catch {
      records = expectedDnsRecords(domain, apexOf(domain));
    }
  }
  return {
    domain,
    status: shop.custom_domain_status,
    records,
    checkedAt: shop.custom_domain_checked_at,
    message: shop.custom_domain_message,
  };
}

/** Page loader for "/": every shop, newest first. */
export async function listShops(): Promise<AdminShopRow[]> {
  await requirePlatformAdmin();
  const [shopsRes, overview, owners, urls] = await Promise.all([
    adminDb()
      .from("shops")
      .select(SHOP_ROW_COLUMNS)
      .order("created_at", { ascending: false })
      .returns<ShopRow[]>(),
    fetchOverview(),
    fetchShopOwners(null),
    adminUrls(),
  ]);
  if (shopsRes.error) throw shopsRes.error;
  const byShop = new Map<string, OwnerRow[]>();
  for (const o of owners) byShop.set(o.shop_id, [...(byShop.get(o.shop_id) ?? []), o]);
  return (shopsRes.data ?? []).map((s) =>
    toRow(s, overview.get(s.id), byShop.get(s.id) ?? [], urls.siteUrl(s)),
  );
}

/** Page loader for "/shops/[id]": null for an unknown or malformed id (→ notFound()). */
export async function getShopDetail(id: string): Promise<AdminShopDetail | null> {
  await requirePlatformAdmin();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data: shop, error } = await adminDb()
    .from("shops")
    .select(SHOP_ROW_COLUMNS)
    .eq("id", id)
    .maybeSingle<ShopRow>();
  if (error) throw error;
  if (!shop) return null;

  const [overview, owners, urls] = await Promise.all([
    fetchOverview(),
    fetchShopOwners(shop.id),
    adminUrls(),
  ]);
  return {
    ...toRow(shop, overview.get(shop.id), owners, urls.siteUrl(shop)),
    owners: owners.map((o) => ({
      userId: o.user_id,
      email: o.email ?? "",
      lastSignInAt: o.last_sign_in_at,
      invitedPending: !o.password_set,
    })),
    domain: storedDomainInfo(shop),
  };
}

/**
 * Creates a shop (status active, default settings), optionally inviting its
 * owner. Slug: malformed → invalid_input, reserved → slug_reserved (TS list,
 * plus the DB CHECK shops_slug_not_reserved as backstop), unique violation →
 * slug_taken.
 */
export async function createShop(
  input: { name: string; slug: string; ownerEmail?: string },
  now: Date = new Date(),
): Promise<ActionResult<CreateShopResult, "slug_taken" | "slug_reserved">> {
  const problem = slugProblem(input.slug);
  if (problem === "invalid") return fail("invalid_input");
  if (problem === "reserved") return fail("slug_reserved");

  const { data, error } = await adminDb()
    .from("shops")
    .insert({ name: input.name, slug: input.slug })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    if (isUniqueViolation(error)) return fail("slug_taken");
    if (isCheckViolation(error)) {
      return fail(
        /slug_not_reserved/.test(error.message ?? "") ? "slug_reserved" : "invalid_input",
      );
    }
    throw error;
  }

  const created = (
    invite: CreateShopResult["invite"],
    inviteError: CreateShopResult["inviteError"],
  ) =>
    ({
      ok: true,
      data: { id: data.id, invite, inviteFailed: inviteError !== null, inviteError },
    }) as const;

  if (!input.ownerEmail) return created(null, null);
  try {
    const invite = await inviteOwner(data.id, input.ownerEmail, now);
    if (invite.ok) return created(invite.data, null);
    const e = invite.error;
    return created(
      null,
      e === "already_owner" || e === "owner_of_other_shop" || e === "not_allowed" ? e : "unknown",
    );
  } catch (e) {
    logActionError("createShop.invite", e, "admin");
    return created(null, "unknown");
  }
}

/** active ↔ inactive. Inactive: site 404s, no reminders, dashboard banner; bookings kept. */
export async function setShopStatus(input: {
  shopId: string;
  status: ShopStatus;
}): Promise<ActionResult> {
  const { data, error } = await adminDb()
    .from("shops")
    .update({ status: input.status })
    .eq("id", input.shopId)
    .select("id");
  if (error) throw error;
  if (!data || data.length === 0) return fail("not_found");
  return { ok: true };
}

/**
 * Page loader for "/shops/new": the slug URL with a "{slug}" placeholder
 * (e.g. "https://{slug}.urigod.ge", "http://{slug}.localhost:3000") for the
 * live preview under the slug field.
 */
export async function slugSiteUrlPattern(): Promise<string> {
  await requirePlatformAdmin();
  const urls = await adminUrls();
  return urls.siteUrl({
    id: "",
    name: "",
    slug: "{slug}",
    status: "active",
    created_at: "",
    custom_domain: null,
    custom_domain_status: null,
    custom_domain_checked_at: null,
    custom_domain_message: null,
  });
}
