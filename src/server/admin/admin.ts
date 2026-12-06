import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { classifyHost } from "@/lib/hosts";
import { adminDb } from "../db/admin";
import { userDb } from "../db/server";
import { serverEnv } from "../env";

export interface PlatformAdmin {
  userId: string;
  email: string | null;
}

/** True when this request came in on admin.{ROOT_DOMAIN}. */
export async function isAdminHost(): Promise<boolean> {
  return classifyHost((await headers()).get("host"), serverEnv().ROOT_DOMAIN).kind === "admin";
}

/**
 * The signed-in super admin, or null.
 *
 * - Only on the admin host (defence in depth: the session cookies are
 *   host-only anyway, so an admin. session never reaches other hosts, and a
 *   Server Action id posted to another host must not act as the admin).
 * - The user is verified server-side with auth.getClaims() (JWT signature
 *   checked; unverified cookie content is never trusted).
 * - The user must have a row in public.platform_admins, read with the
 *   service-role client (there are no platform-admin RLS policies, D-30).
 * - Deduplicated per request with React `cache`.
 *
 * After this check the admin layer uses adminDb() for everything, because the
 * admin works across shops; shop ids from the client are always looked up
 * before use (unknown id → "not_found").
 */
export const getPlatformAdmin = cache(async (): Promise<PlatformAdmin | null> => {
  if (!(await isAdminHost())) return null;
  const db = await userDb();
  const { data: auth, error: authError } = await db.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (authError || !userId) return null;

  if (!(await isPlatformAdminUser(userId))) return null;
  return { userId, email: typeof auth.claims.email === "string" ? auth.claims.email : null };
});

/**
 * For admin pages and layouts: the admin, or a redirect to /login.
 * Server Actions use getPlatformAdmin() (via adminAction) → "unauthorized".
 */
export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/login");
  return admin;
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
