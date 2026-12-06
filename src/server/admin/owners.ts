import "server-only";
import type { ActionResult, InviteLink, InviteOwnerError } from "@/lib/admin-contract";
import { businessError } from "../dashboard/db-errors";
import { adminDb } from "../db/admin";
import { fail } from "./action";
import { isPlatformAdminUser } from "./admin";
import { inviteDecision, type UserByEmail } from "./invite-decision";
import { buildInviteLink } from "./invite-link";
import { adminUrls } from "./rows";

/*
 * Shop owners managed by the super admin. No email is ever sent (D-29):
 * auth.admin.generateLink() creates the token (and, for "invite", the user)
 * without mailing anything, and we return OUR link built from
 * properties.hashed_token (never the action_link, which uses the implicit
 * flow). Links are single-use and expire after GoTrue's otp_expiry (24 h).
 * Never log a link or a hashed token.
 *
 * Platform admins are never owners and never get a link from these flows
 * (M6 review, finding 1): checked here, and the DB trigger refuses
 * shop_members rows for them ('platform_admin_not_allowed').
 */

type LinkType = "invite" | "recovery";

interface GeneratedLink {
  userId: string;
  hashedToken: string;
  type: LinkType;
}

class EmailExistsError extends Error {}

async function generate(type: LinkType, email: string): Promise<GeneratedLink> {
  const { data, error } = await adminDb().auth.admin.generateLink({ type, email });
  if (error) {
    // invite for an already confirmed account → email_exists (code only).
    if (type === "invite" && error.code === "email_exists") {
      throw new EmailExistsError("email_exists");
    }
    throw error;
  }
  const hashedToken = data.properties?.hashed_token;
  const userId = data.user?.id;
  if (!hashedToken || !userId) throw new Error(`generateLink(${type}) returned no token/user`);
  return { userId, hashedToken, type };
}

/** invite (creates or re-invites an unconfirmed user); confirmed account → recovery. */
async function inviteOrRecovery(email: string): Promise<GeneratedLink> {
  try {
    return await generate("invite", email);
  } catch (e) {
    if (!(e instanceof EmailExistsError)) throw e;
    return generate("recovery", email);
  }
}

async function userByEmail(email: string): Promise<UserByEmail | null> {
  const { data, error } = await adminDb().rpc("admin_user_by_email", { p_email: email });
  if (error) throw error;
  const rows = (data ?? []) as UserByEmail[];
  return rows[0] ?? null;
}

async function shopExists(shopId: string): Promise<boolean> {
  const { data, error } = await adminDb().from("shops").select("id").eq("id", shopId).maybeSingle();
  if (error) throw error;
  return data !== null;
}

async function isOwner(shopId: string, userId: string): Promise<boolean> {
  const { data, error } = await adminDb()
    .from("shop_members")
    .select("user_id")
    .eq("shop_id", shopId)
    .eq("user_id", userId)
    .eq("role", "owner")
    .maybeSingle();
  if (error) throw error;
  return data !== null;
}

/** Adds the owner membership; the DB refuses platform admins → "not_allowed". */
async function addMembership(shopId: string, userId: string): Promise<"ok" | "not_allowed"> {
  const { error } = await adminDb()
    .from("shop_members")
    .upsert({ user_id: userId, shop_id: shopId, role: "owner" }, { onConflict: "user_id,shop_id" });
  if (!error) return "ok";
  if (businessError(error, ["platform_admin_not_allowed"])) return "not_allowed";
  throw error;
}

const NO_LINK: InviteLink = { link: null, kind: null, expiresAt: null };

async function linkFor(gen: GeneratedLink, now: Date): Promise<InviteLink> {
  const { appUrl } = await adminUrls();
  return buildInviteLink({ appUrl, hashedToken: gen.hashedToken, type: gen.type, now });
}

/**
 * Adds `email` (already normalized by Zod) as an owner of the shop. The user
 * is looked up with admin_user_by_email (no token is generated just to learn
 * an id); then see inviteDecision:
 *   unknown email → generateLink("invite") creates the user (no password) → invite link;
 *   existing account without a shop → membership; a link (invite, or recovery
 *   for a confirmed account) only if it has no password, else link = null;
 *   platform admin → "not_allowed"; owner here → "already_owner"; owner of
 *   another shop → "owner_of_other_shop".
 */
export async function inviteOwner(
  shopId: string,
  email: string,
  now: Date = new Date(),
): Promise<ActionResult<InviteLink, InviteOwnerError>> {
  if (!(await shopExists(shopId))) return fail("not_found");
  const decision = inviteDecision(await userByEmail(email), shopId);
  if (decision.kind === "refuse") return fail(decision.error);

  if (decision.kind === "new") {
    // generateLink("invite") creates the user. email_exists here means a
    // concurrent create; it surfaces as "unknown" and the admin retries.
    const gen = await generate("invite", email);
    if ((await addMembership(shopId, gen.userId)) === "not_allowed") return fail("not_allowed");
    return { ok: true, data: await linkFor(gen, now) };
  }

  if ((await addMembership(shopId, decision.userId)) === "not_allowed") {
    return fail("not_allowed");
  }
  if (!decision.needsLink) return { ok: true, data: NO_LINK };
  const gen = await inviteOrRecovery(email);
  return { ok: true, data: await linkFor(gen, now) };
}

/**
 * A fresh one-time link for an existing owner of this shop: "invite" while
 * the account has never been confirmed (invite not completed), else
 * "recovery" (password reset). Any older unused link of the same kind stops
 * working (GoTrue keeps one token per kind). Platform admins → "not_allowed".
 */
export async function ownerAccessLink(
  shopId: string,
  userId: string,
  now: Date = new Date(),
): Promise<ActionResult<InviteLink, "not_allowed">> {
  if (!(await isOwner(shopId, userId))) return fail("not_found");
  if (await isPlatformAdminUser(userId)) return fail("not_allowed");
  const { data, error } = await adminDb().auth.admin.getUserById(userId);
  if (error) throw error;
  const email = data.user?.email;
  if (!email) return fail("not_found");

  const gen = data.user.email_confirmed_at
    ? await generate("recovery", email)
    : await inviteOrRecovery(email);
  return { ok: true, data: await linkFor(gen, now) };
}

/**
 * Removes the owner membership (the auth user stays) through
 * public.admin_remove_owner, which locks the shop row so two concurrent
 * removals can't leave the shop without an owner. Its result: 'ok' |
 * 'not_found' | 'last_owner'.
 */
export async function removeOwner(
  shopId: string,
  userId: string,
): Promise<ActionResult<void, "last_owner">> {
  const { data, error } = await adminDb().rpc("admin_remove_owner", {
    p_shop_id: shopId,
    p_user_id: userId,
  });
  if (error) throw error;
  if (data === "ok") return { ok: true };
  if (data === "not_found") return fail("not_found");
  if (data === "last_owner") return fail("last_owner");
  throw new Error(`admin_remove_owner returned ${String(data)}`);
}
