"use server";

import { RedirectType, redirect } from "next/navigation";
import type { ActionResult, SetPasswordError, SetPasswordInput } from "@/lib/dashboard-contract";
import { confirmEmailLink, setPassword } from "@/server/dashboard/password";

/*
 * Invite / reset links and the password after them. Contract:
 * src/lib/dashboard-contract.ts. Logic lives in src/server/dashboard/password.ts.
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
