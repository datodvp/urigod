"use server";

import { redirect } from "next/navigation";
import type { ActionResult, SignInError, SignInInput } from "@/lib/dashboard-contract";
import { signIn, signOut } from "@/server/dashboard/auth";

/*
 * Owner auth Server Actions. Contract: src/lib/dashboard-contract.ts.
 * Logic lives in src/server/dashboard/auth.ts.
 */

/** On success the Supabase auth cookies are set; the UI navigates to "/". */
export async function signInAction(input: SignInInput): Promise<ActionResult<void, SignInError>> {
  return signIn(input);
}

/** Signs this device out, then redirects to /login. */
export async function signOutAction(): Promise<void> {
  await signOut();
  redirect("/login");
}
