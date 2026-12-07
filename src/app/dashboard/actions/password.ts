"use server";

import { RedirectType, redirect } from "next/navigation";
import type { ActionResult, SetPasswordError, SetPasswordInput } from "@/lib/dashboard-contract";
import type { ChangePasswordError, ChangePasswordInput } from "@/lib/pilot-contract";
import { ownerAction } from "@/server/dashboard/action";
import { changePassword, confirmEmailLink, setPassword } from "@/server/dashboard/password";
import { changePasswordInput } from "@/server/dashboard/schemas";

/*
 * Invite / reset links and the password after them. Contract:
 * src/lib/dashboard-contract.ts (links) and src/lib/pilot-contract.ts (change). Logic lives in src/server/dashboard/password.ts.
 */

/**
 * POST from the /auth/confirm page (form fields token_hash, type). Uses the
 * one-time token (verifyOtp → session cookies) and redirects:
 *   ok      → /set-password
 *   failure → /login?error=link_invalid
 * Only this POST consumes the token; GET /auth/confirm just renders the
 * "Continue" button (D-32: link previews must not burn the link). Works
 * without JavaScript too (plain form POST → 303).
 */
export async function confirmLinkAction(formData: FormData): Promise<void> {
  const ok = await confirmEmailLink(formData);
  // replace: "Back" must not return to the page holding the (used) token.
  redirect(ok ? "/set-password" : "/login?error=link_invalid", RedirectType.replace);
}

/** On ok the UI navigates to "/". */
export async function setPasswordAction(
  input: SetPasswordInput,
): Promise<ActionResult<void, SetPasswordError>> {
  return setPassword(input);
}

/**
 * Signed-in owner changes their password (current password required). This
 * session stays signed in; other devices too (Supabase default).
 */
export async function changePasswordAction(
  input: ChangePasswordInput,
): Promise<ActionResult<void, ChangePasswordError>> {
  return ownerAction("changePassword", changePasswordInput, input, changePassword);
}
