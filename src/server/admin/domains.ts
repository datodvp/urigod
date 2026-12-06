import "server-only";
import type { ActionResult, DomainError, DomainInfo, DomainStatus } from "@/lib/admin-contract";
import { normalizeCustomDomain, parentDomains } from "@/lib/domain";
import { isCheckViolation, isUniqueViolation, logActionError } from "../dashboard/db-errors";
import { adminDb } from "../db/admin";
import { DomainProviderError, getDomainProvider, type DomainProvider } from "../domains";
import { nextDomainStatus } from "../domains/status";
import { serverEnv } from "../env";
import { fail } from "./action";

/*
 * Custom domains of a shop (super admin). Flow:
 *   set     normalize → DB uniqueness pre-check → provider.add (domain + www
 *           alias) → store custom_domain, status "pending", checked_at, message
 *           → remove the shop's previous domain from the provider (best effort)
 *   refresh provider.get → nextDomainStatus → store
 *   remove  provider.remove → clear all four columns together (the DB CHECK
 *           wants status null iff domain null)
 * Writes are guarded with `.eq("custom_domain", domain)` so a concurrent change
 * of the same shop is never overwritten with stale provider data.
 * Links (cancel SMS, "open site") use the domain only once it is "verified"
 * (shopSiteUrl / claim_due_reminders).
 */

interface DomainRow {
  id: string;
  custom_domain: string | null;
  custom_domain_status: DomainStatus | null;
}

const MESSAGE_MAX = 300; // CHECK shops_custom_domain_message_len

async function loadShop(shopId: string): Promise<DomainRow | null> {
  const { data, error } = await adminDb()
    .from("shops")
    .select("id, custom_domain, custom_domain_status")
    .eq("id", shopId)
    .maybeSingle<DomainRow>();
  if (error) throw error;
  return data;
}

/** Provider errors → their code (logged without secrets); anything else is rethrown. */
function providerFailure(action: string, e: unknown): { ok: false; error: DomainError } {
  if (e instanceof DomainProviderError) {
    logActionError(action, { message: e.message, code: e.code }, "admin");
    return fail(e.code);
  }
  throw e;
}

function provider(): DomainProvider {
  return getDomainProvider(); // throws DomainProviderError("provider_unavailable")
}

const clip = (m: string | null) => (m ? m.slice(0, MESSAGE_MAX) : null);

/**
 * True when another shop's custom domain equals `domain`, is one of its
 * parents (book.madmen.ge vs madmen.ge) or one of its subdomains (M6 review,
 * finding 4): a shop must not take over hosts under another shop's domain,
 * nor claim a parent of one. Domains contain only [a-z0-9.-], so the LIKE
 * pattern needs no escaping.
 */
async function overlapsOtherShop(domain: string, shopId: string): Promise<boolean> {
  const [same, below] = await Promise.all([
    adminDb()
      .from("shops")
      .select("id")
      .in("custom_domain", [domain, ...parentDomains(domain)])
      .neq("id", shopId)
      .limit(1),
    adminDb()
      .from("shops")
      .select("id")
      .like("custom_domain", `%.${domain}`)
      .neq("id", shopId)
      .limit(1),
  ]);
  if (same.error) throw same.error;
  if (below.error) throw below.error;
  return (same.data?.length ?? 0) > 0 || (below.data?.length ?? 0) > 0;
}

export async function setCustomDomain(
  input: { shopId: string; domain: string },
  now: Date = new Date(),
): Promise<ActionResult<DomainInfo, DomainError>> {
  const env = serverEnv();
  const normalized = normalizeCustomDomain(input.domain, env.ROOT_DOMAIN, env.PLATFORM_DOMAINS);
  if (!normalized.ok) return fail("invalid_domain");
  const domain = normalized.domain;

  const shop = await loadShop(input.shopId);
  if (!shop) return fail("not_found");
  if (shop.custom_domain === domain) return refreshDomain({ shopId: shop.id }, now);
  if (await overlapsOtherShop(domain, shop.id)) return fail("domain_taken");

  let p: DomainProvider;
  let state;
  try {
    p = provider();
    state = await p.add(domain);
  } catch (e) {
    return providerFailure("setCustomDomain", e);
  }

  const checkedAt = now.toISOString();
  const message = clip(state.message);
  let update = adminDb()
    .from("shops")
    .update({
      custom_domain: domain,
      custom_domain_status: "pending",
      custom_domain_checked_at: checkedAt,
      custom_domain_message: message,
    })
    .eq("id", shop.id);
  update = shop.custom_domain
    ? update.eq("custom_domain", shop.custom_domain)
    : update.is("custom_domain", null);
  const { data: updated, error } = await update.select("id");
  if (error) {
    // Not removed from the provider: if another shop won the race, it is theirs now.
    if (isUniqueViolation(error)) return fail("domain_taken");
    if (isCheckViolation(error)) return fail("invalid_domain");
    throw error;
  }
  if (!updated || updated.length === 0) return fail("not_found"); // changed concurrently

  if (shop.custom_domain) {
    await p.remove(shop.custom_domain).catch((e: unknown) => {
      logActionError("setCustomDomain.removeOld", e, "admin");
    });
  }
  return {
    ok: true,
    data: { domain, status: "pending", records: state.records, checkedAt, message },
  };
}

export async function refreshDomain(
  input: { shopId: string },
  now: Date = new Date(),
): Promise<ActionResult<DomainInfo, DomainError>> {
  const shop = await loadShop(input.shopId);
  if (!shop || !shop.custom_domain) return fail("not_found");
  const domain = shop.custom_domain;

  let state;
  try {
    state = await provider().get(domain);
  } catch (e) {
    return providerFailure("refreshDomain", e);
  }
  const status = nextDomainStatus(shop.custom_domain_status, state);
  const checkedAt = now.toISOString();
  const message = clip(state.message);
  const { data: updated, error } = await adminDb()
    .from("shops")
    .update({
      custom_domain_status: status,
      custom_domain_checked_at: checkedAt,
      custom_domain_message: message,
    })
    .eq("id", shop.id)
    .eq("custom_domain", domain)
    .select("id");
  if (error) throw error;
  if (!updated || updated.length === 0) return fail("not_found");
  return {
    ok: true,
    data: {
      domain,
      status,
      records: status === "verified" ? [] : state.records,
      checkedAt,
      message,
    },
  };
}

export async function removeCustomDomain(input: {
  shopId: string;
}): Promise<ActionResult<void, DomainError>> {
  const shop = await loadShop(input.shopId);
  if (!shop) return fail("not_found");
  if (!shop.custom_domain) return { ok: true };
  const domain = shop.custom_domain;

  try {
    await provider().remove(domain);
  } catch (e) {
    return providerFailure("removeCustomDomain", e);
  }
  const { error } = await adminDb()
    .from("shops")
    .update({
      custom_domain: null,
      custom_domain_status: null,
      custom_domain_checked_at: null,
      custom_domain_message: null,
    })
    .eq("id", shop.id)
    .eq("custom_domain", domain);
  if (error) throw error;
  return { ok: true };
}
