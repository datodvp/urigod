import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { classifyHost } from "@/lib/hosts";
import type { AdminMfaState } from "@/lib/pilot-contract";
import { adminDb } from "../db/admin";
import { userDb } from "../db/server";
import { serverEnv } from "../env";
import { adminMfaStateFor } from "./mfa-logic";

export interface PlatformAdmin {
  userId: string;
  email: string | null;
}

/** A platform admin with a verified session of any assurance level (aal1 or aal2). */
export interface SignedInAdmin extends PlatformAdmin {
  /** JWT claim `aal`: "aal1" = password only, "aal2" = password + TOTP. */
  aal: "aal1" | "aal2";
}

/** True when this request came in on admin.{ROOT_DOMAIN}. */
export async function isAdminHost(): Promise<boolean> {
  return classifyHost((await headers()).get("host"), serverEnv().ROOT_DOMAIN).kind === "admin";
}

/**
 * The signed-in platform admin at ANY assurance level, or null. Only for the
 * MFA step itself (getAdminMfaState, the /mfa actions); everything else must
 * use getPlatformAdmin(), which requires aal2.
 *
 * - Only on the admin host (defence in depth: the session cookies are
 *   host-only anyway, so an admin. session never reaches other hosts, and a
 *   Server Action id posted to another host must not act as the admin).
 * - The user is verified server-side with auth.getClaims() (JWT signature
 *   checked; unverified cookie content is never trusted).
 * - The user must have a row in public.platform_admins, read with the
 *   service-role client (there are no platform-admin RLS policies, D-30).
 * - Deduplicated per request with React `cache`.
 */
export const getSignedInAdmin = cache(async (): Promise<SignedInAdmin | null> => {
  if (!(await isAdminHost())) return null;
  const db = await userDb();
  const { data: auth, error: authError } = await db.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (authError || !userId) return null;
  const claimedAal: unknown = auth.claims.aal;
  if (claimedAal !== "aal1" && claimedAal !== "aal2") return null;
  const aal: SignedInAdmin["aal"] = claimedAal;

  if (!(await isPlatformAdminUser(userId))) return null;
  return {
    userId,
    email: typeof auth.claims.email === "string" ? auth.claims.email : null,
    aal,
  };
});

/**
 * The signed-in super admin, or null. Requires the JWT claim aal = "aal2"
 * (password + TOTP in this session, Milestone 7), on top of the checks in
 * getSignedInAdmin. Deduplicated per request.
 *
 * After this check the admin layer uses adminDb() for everything, because the
 * admin works across shops; shop ids from the client are always looked up
 * before use (unknown id → "not_found").
 */
export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  const admin = await getSignedInAdmin();
  if (!admin || admin.aal !== "aal2") return null;
  return { userId: admin.userId, email: admin.email };
});

/**
 * MFA state of the signed-in platform admin (admin host only):
 *   aal2 → "done"; aal1 without a verified TOTP factor → "enroll";
 *   aal1 with one → "challenge"; no admin session → null.
 * The factor list comes from GoTrue (auth.mfa.listFactors → getUser), so it is
 * only fetched for aal1 sessions. Deduplicated per request.
 */
export const getAdminMfaState = cache(async (): Promise<AdminMfaState | null> => {
  const admin = await getSignedInAdmin();
  if (!admin) return null;
  if (admin.aal === "aal2") return "done";
  return adminMfaStateFor(admin.aal, (await verifiedTotpFactorIds()).length > 0);
});

/** Ids of the current user's verified TOTP factors (user session, GoTrue). */
export async function verifiedTotpFactorIds(): Promise<string[]> {
  const db = await userDb();
  const { data, error } = await db.auth.mfa.listFactors();
  if (error) throw error;
  return data.totp.map((f) => f.id);
}

/**
 * For admin pages and layouts: the aal2 admin, or a redirect — to /mfa for a
 * platform admin whose session is still aal1 (password only), to /login for
 * everyone else. Server Actions use getPlatformAdmin() (via adminAction) →
 * "unauthorized".
 */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (admin) return admin;
  const signedIn = await getSignedInAdmin();
  redirect(signedIn?.aal === "aal1" ? "/mfa" : "/login");
}

/** Is this user id a platform admin? (sign-in check; service role). */
export async function isPlatformAdminUser(userId: string): Promise<boolean> {
  const { data, error } = await adminDb()
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle<{ user_id: string }>();
  if (error) throw error;
  return data !== null;
}
