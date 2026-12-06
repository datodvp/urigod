/**
 * Contract between the super admin UI (admin.{root}, internal route /admin)
 * and its server layer (src/server/admin/*, src/app/admin/actions/*). Types
 * only, safe to import from client code.
 *
 * Rules shared by every action:
 *   - The caller must be a signed-in user listed in public.platform_admins
 *     (requirePlatformAdmin / getPlatformAdmin in src/server/admin/admin.ts,
 *     verified server-side on every page and action). Otherwise "unauthorized".
 *   - After that check the server uses the service-role client (adminDb()),
 *     because the admin works across shops. Every input is validated with Zod.
 *   - Actions return results and only throw on bugs, like the dashboard
 *     (ActionResult from dashboard-contract).
 *   - No email is sent (decision D-29): owner invites and password resets
 *     produce a one-time link that the admin copies and sends themselves.
 */
import type { ActionResult } from "@/lib/dashboard-contract";

export type { ActionResult };

// ---------------------------------------------------------------------------
// Auth   (src/app/admin/actions/auth.ts)
//   adminSignInAction({ email, password }) → ActionResult<void, "invalid_credentials" | "rate_limited" | "not_admin">
//     "not_admin": valid account that is not a platform admin (signed out again).
//   adminSignOutAction() → redirect("/login")
// ---------------------------------------------------------------------------

export interface AdminSignInInput {
  email: string;
  password: string;
}

export type AdminSignInError = "invalid_credentials" | "rate_limited" | "not_admin";

// ---------------------------------------------------------------------------
// Shops overview   (page loader listShops in src/server/admin/shops.ts)
//   Route "/" (admin host). Newest first. Counts exclude cancelled bookings.
// ---------------------------------------------------------------------------

export type ShopStatus = "active" | "inactive";

/** Domain state as stored in the DB and refreshed from the domain provider. */
export type DomainStatus = "pending" | "verified" | "misconfigured";

export interface AdminShopRow {
  id: string;
  name: string;
  slug: string;
  status: ShopStatus;
  createdAt: string;
  customDomain: string | null;
  domainStatus: DomainStatus | null;
  ownerEmails: string[];
  bookings: { total: number; last30Days: number; upcoming: number };
  /** Public booking site (custom domain only when verified). */
  siteUrl: string;
}

// ---------------------------------------------------------------------------
// Create shop   (src/app/admin/actions/shops.ts)
//   createShopAction(input) → ActionResult<CreateShopResult, "slug_taken" | "slug_reserved">
//     Creates the shop with default settings (status active). Slug rules: the
//     DB CHECK (lowercase a-z0-9-, 1–40, no leading/trailing dash) plus a
//     reserved list (app, admin, www, api, mail, …) enforced in DB and TS
//     (src/lib/slug.ts: RESERVED_SLUGS, slugProblem). A malformed slug or
//     ownerEmail → "invalid_input" (nothing is created).
//     With ownerEmail the owner is invited in the same action. The shop is
//     created even if the invite fails (inviteFailed: true, inviteError says
//     why; the UI tells the admin to retry with inviteOwnerAction on the shop
//     page).
// ---------------------------------------------------------------------------

export interface CreateShopInput {
  /** 1–100 chars. */
  name: string;
  slug: string;
  /** Optional: invite an owner right away (same as inviteOwnerAction). */
  ownerEmail?: string;
}

export interface CreateShopResult {
  id: string;
  /** The owner invite when ownerEmail was given and succeeded, else null. */
  invite: InviteLink | null;
  /** ownerEmail was given but the invite failed (shop exists anyway). */
  inviteFailed: boolean;
  /** Why the invite failed (same codes as inviteOwnerAction, or "unknown"); null otherwise. */
  inviteError: InviteOwnerError | "unknown" | null;
}

// ---------------------------------------------------------------------------
// Shop detail   (page loader getShopDetail(id) → AdminShopDetail | null)
//   Route "/shops/[id]".
// ---------------------------------------------------------------------------

export interface AdminShopDetail extends AdminShopRow {
  owners: { userId: string; email: string; lastSignInAt: string | null; invitedPending: boolean }[];
  domain: DomainInfo | null;
}

// ---------------------------------------------------------------------------
// Status   setShopStatusAction({ shopId, status }) → ActionResult
//   inactive: booking site 404s, no reminders, owner dashboard shows a banner.
//   Existing bookings are kept.
// ---------------------------------------------------------------------------

export interface SetShopStatusInput {
  shopId: string;
  status: ShopStatus;
}

// ---------------------------------------------------------------------------
// Owners
//   inviteOwnerAction({ shopId, email }) → ActionResult<InviteLink, InviteOwnerError>
//     New email: creates the auth user (no password) and returns an invite
//     link. Existing user who owns no shop: adds the membership and returns a
//     password-set link only if they never set one (else link = null).
//     "already_owner": owner of this shop. "owner_of_other_shop": owns another
//     shop (v1: one shop per owner). "not_allowed": a platform admin account
//     (admins can never be owners, and no owner flow may make a link for them).
//   ownerAccessLinkAction({ shopId, userId }) → ActionResult<InviteLink, "not_allowed">
//     A fresh one-time link: invite (never confirmed) or password reset.
//   removeOwnerAction({ shopId, userId }) → ActionResult<void, "last_owner">
//     Removes the membership only (the auth user stays). Atomic in SQL
//     (admin_remove_owner locks the shop row).
// Links point to the dashboard: {app url}/auth/confirm?token_hash=…&type=invite|recovery
// → the dashboard verifies the token, signs the user in, and sends them to
// /set-password. Links are single-use and expire (auth otp_expiry, 24 h).
// ---------------------------------------------------------------------------

export type InviteOwnerError = "already_owner" | "owner_of_other_shop" | "not_allowed";

export interface InviteOwnerInput {
  shopId: string;
  email: string;
}

export interface OwnerRefInput {
  shopId: string;
  userId: string;
}

export interface InviteLink {
  /** Absolute URL to copy and send to the owner, or null when none is needed. */
  link: string | null;
  kind: "invite" | "recovery" | null;
  /** ISO instant when the link stops working. */
  expiresAt: string | null;
}

// ---------------------------------------------------------------------------
// Custom domain
//   setCustomDomainAction({ shopId, domain }) → ActionResult<DomainInfo, DomainError>
//     Normalizes (lowercase, no scheme/path/port, strips "www."), rejects
//     ROOT_DOMAIN and its subdomains, IPs and localhost; adds "domain" and
//     "www.domain" (redirecting to the apex) to the hosting project through
//     the DomainProvider; stores custom_domain with status "pending".
//   refreshDomainAction({ shopId }) → ActionResult<DomainInfo, DomainError>
//     Asks the provider again and stores the new status (verified when the
//     project domain is verified and DNS is configured).
//   removeCustomDomainAction({ shopId }) → ActionResult<void, DomainError>
//     Removes both names from the provider and clears the columns.
// Until "verified", the slug URL is used for links (SMS cancel links,
// "open booking site"); the custom host itself already resolves to the shop.
// ---------------------------------------------------------------------------

export interface SetCustomDomainInput {
  shopId: string;
  domain: string;
}

export type DomainError =
  "invalid_domain" | "domain_taken" | "provider_unavailable" | "provider_error";

export interface DnsRecord {
  type: "A" | "CNAME" | "TXT";
  /** Host/name as the registrar shows it, e.g. "@", "www", "_vercel". */
  name: string;
  value: string;
}

export interface DomainInfo {
  domain: string;
  status: DomainStatus;
  /** What the shop must set at its DNS provider; empty once verified. */
  records: DnsRecord[];
  checkedAt: string | null;
  /** Human-readable provider hint (e.g. "Domain is used by another project"), English. */
  message: string | null;
}
