"use server";

import { redirect } from "next/navigation";
import type { ActionResult, AdminSignInError, AdminSignInInput } from "@/lib/admin-contract";
import { adminSignIn, adminSignOut } from "@/server/admin/auth";

/*
 * Super admin auth Server Actions. Contract: src/lib/admin-contract.ts.
 * Logic lives in src/server/admin/auth.ts.
 */

/** On success the Supabase auth cookies are set (admin host only); the UI navigates to "/". */
export async function adminSignInAction(
  input: AdminSignInInput,
): Promise<ActionResult<void, AdminSignInError>> {
  return adminSignIn(input);
}

/** Signs this device out of the admin, then redirects to /login. */
export async function adminSignOutAction(): Promise<void> {
  await adminSignOut();
  redirect("/login");
}
