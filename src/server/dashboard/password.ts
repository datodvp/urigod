import "server-only";
import type { ActionResult, SetPasswordError } from "@/lib/dashboard-contract";
import type { ChangePasswordError } from "@/lib/pilot-contract";
import { isPlatformAdminUser } from "../admin/admin";
import { userDb } from "../db/server";
import { firstBlockedRule } from "../rate-limit";
import { changePasswordRules, setPasswordRules } from "../rate-limit-rules";
import { fail } from "./action";
import { confirmLinkQuery, setPasswordInput } from "./schemas";
import { logActionError } from "./db-errors";
import { isFreshLinkSession } from "./link-session";
import type { Owner } from "./owner";
import { changePasswordErrorFor } from "./password-errors";

/**
 * GET /auth/confirm (page): checks the link's query WITHOUT using the token.
 * Returns the validated values for the page's POST form, or null.
 */
export function readConfirmLink(params: {
  get(name: string): unknown;
}): { token_hash: string; type: "invite" | "recovery" } | null {
  const parsed = confirmLinkQuery.safeParse({
    token_hash: params.get("token_hash"),
    type: params.get("type"),
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Verifies a one-time invite / recovery link built by the super admin
 * (src/server/admin/invite-link.ts). Called from the POST of the /auth/confirm
 * page (confirmLinkAction), never on GET, so link previews and scanners don't
 * use the token up (D-32). verifyOtp({ token_hash, type }) on the
 * cookie-writing userDb() client signs the user in (the Server Action response
 * carries the session cookies). Returns false for a malformed, used or expired
 * link. The token is never logged.
 */
export async function confirmEmailLink(params: { get(name: string): unknown }): Promise<boolean> {
  const parsed = confirmLinkQuery.safeParse({
    token_hash: params.get("token_hash"),
    type: params.get("type"),
  });
  if (!parsed.success) return false;
  try {
    const db = await userDb();
    const { data, error } = await db.auth.verifyOtp({
      token_hash: parsed.data.token_hash,
      type: parsed.data.type,
    });
    if (error || !data.session) {
      // Expected for used/expired links; log the code only.
      console.warn("[dashboard confirmEmailLink] rejected", error?.code ?? "no_session");
      return false;
    }
    return true;
  } catch (e) {
    logActionError("confirmEmailLink", e);
    return false;
  }
}

/**
 * Sets the signed-in user's password (after an invite / recovery link).
 *   1. Zod: PASSWORD_MIN_LENGTH chars … 72 UTF-8 bytes → else "invalid_input".
 *   2. A verified session (getClaims) → else "unauthorized". Any user with a
 *      session may call this, so membership is checked next.
 *   3. The session must come from an invite / recovery link opened in the last
 *      15 minutes (JWT amr: "otp" / "recovery" / "invite", isFreshLinkSession)
 *      → else "link_required". A normal password session can't change the
 *      password here (M6 review, finding 7); owners ask the admin for a reset
 *      link.
 *   4. Platform admins → signed out, "no_shop" (defence in depth: admins are
 *      never owners, the DB refuses their memberships; M6 review, finding 1).
 *   5. Must own a shop (shop_members role 'owner', via RLS) → else signed out,
 *      "no_shop".
 *   6. Rate limit setPasswordRules (10 / user / hour) → "rate_limited".
 *   7. auth.updateUser({ password }). GoTrue weak_password → "weak_password";
 *      same_password (unchanged) counts as success; 429 → "rate_limited".
 */
export async function setPassword(
  raw: unknown,
  now: Date = new Date(),
): Promise<ActionResult<void, SetPasswordError>> {
  const parsed = setPasswordInput.safeParse(raw);
  if (!parsed.success) return fail("invalid_input");
  try {
    const db = await userDb();
    const { data: auth, error: authError } = await db.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError || !userId) return fail("unauthorized");
    if (!isFreshLinkSession(auth.claims.amr, Math.floor(now.getTime() / 1000))) {
      return fail("link_required");
    }
    if (await isPlatformAdminUser(userId)) {
      await db.auth.signOut({ scope: "local" });
      return fail("no_shop");
    }

    const { data: member, error: memberError } = await db
      .from("shop_members")
      .select("shop_id")
      .eq("user_id", userId)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle<{ shop_id: string }>();
    if (memberError) throw memberError;
    if (!member) {
      await db.auth.signOut({ scope: "local" });
      return fail("no_shop");
    }

    if (await firstBlockedRule(setPasswordRules(userId))) return fail("rate_limited");

    const { error } = await db.auth.updateUser({ password: parsed.data.password });
    if (error) {
      if (error.code === "same_password") return { ok: true };
      if (error.code === "weak_password") return fail("weak_password");
      if (error.status === 429) return fail("rate_limited");
      throw error;
    }
    return { ok: true };
  } catch (e) {
    logActionError("setPassword", e);
    return fail("unknown");
  }
}

/**
 * A signed-in owner changes their password from the dashboard (Milestone 7,
 * src/lib/pilot-contract.ts). Called through ownerAction (signed-in owner,
 * Zod changePasswordInput → "invalid_input").
 *   1. Rate limit changePasswordRules (5 / user / hour; every attempt counts)
 *      → "rate_limited".
 *   2. auth.updateUser({ password, current_password }) on the owner's own
 *      cookie session. GoTrue checks the current password itself because
 *      auth.email.require_current_password is on (M7 review, finding 1: an
 *      app-side check alone is useless, since any access token can call
 *      PUT /auth/v1/user directly). Errors via changePasswordErrorFor:
 *      current_password_invalid → "wrong_password", weak_password,
 *      same_password, 429 → "rate_limited"; anything else throws.
 *      Sessions opened by an invite / recovery link are exempt from the
 *      GoTrue check (that is what setPassword relies on).
 * Other devices stay signed in (Supabase default; documented gap).
 */
export async function changePassword(
  owner: Owner,
  input: { currentPassword: string; newPassword: string },
): Promise<ActionResult<void, ChangePasswordError>> {
  if (await firstBlockedRule(changePasswordRules(owner.userId))) return fail("rate_limited");

  const db = await userDb();
  const { error } = await db.auth.updateUser({
    password: input.newPassword,
    current_password: input.currentPassword,
  });
  if (error) {
    const mapped = changePasswordErrorFor(error);
    if (mapped) return fail(mapped);
    throw error;
  }
  return { ok: true };
}
