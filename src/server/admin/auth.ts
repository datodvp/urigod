import "server-only";
import type { ActionResult, AdminSignInError } from "@/lib/admin-contract";
import { passwordSignIn, signOut } from "../dashboard/auth";
import { fail } from "../dashboard/action";
import { adminSignInRules } from "../rate-limit-rules";
import { isAdminHost, isPlatformAdminUser } from "./admin";

/**
 * Super admin password sign-in (admin host only). Same flow as the owner
 * sign-in (passwordSignIn): Zod → adminSignInRules (IP 10 / 15 min, email
 * 5 / hour; separate buckets) → signInWithPassword (host-only cookies on
 * admin.{root}) → the user must be in public.platform_admins, else signed
 * out again → "not_admin".
 */
export async function adminSignIn(raw: unknown): Promise<ActionResult<void, AdminSignInError>> {
  if (!(await isAdminHost())) return fail("unauthorized");
  return passwordSignIn(raw, {
    name: "signIn",
    scope: "admin",
    rules: adminSignInRules,
    denied: "not_admin",
    authorize: (_db, userId) => isPlatformAdminUser(userId),
  });
}

/** Ends this device's admin session. Never throws. */
export async function adminSignOut(): Promise<void> {
  await signOut("admin");
}
