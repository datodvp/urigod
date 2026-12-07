"use server";

import { z } from "zod";
import type { ActionResult } from "@/lib/dashboard-contract";
import type {
  MfaEnrollError,
  MfaEnrollment,
  MfaVerifyError,
  MfaVerifyInput,
} from "@/lib/pilot-contract";
import { adminMfaAction } from "@/server/admin/action";
import { enrollAdminMfa, verifyAdminMfa } from "@/server/admin/mfa";
import { mfaVerifyInput } from "@/server/admin/mfa-logic";

/*
 * Super admin TOTP Server Actions (route /mfa on the admin host). Contract:
 * src/lib/pilot-contract.ts. Logic lives in src/server/admin/mfa.ts. Both run
 * through adminMfaAction: a platform admin with an aal1 or aal2 session.
 */

/** Starts TOTP enrollment: QR code + secret for the authenticator app. */
export async function adminMfaEnrollAction(): Promise<ActionResult<MfaEnrollment, MfaEnrollError>> {
  return adminMfaAction("mfaEnroll", z.undefined(), undefined, enrollAdminMfa);
}

/** Verifies a 6-digit code; on ok the session is aal2 and the UI navigates to "/". */
export async function adminMfaVerifyAction(
  input: MfaVerifyInput,
): Promise<ActionResult<void, MfaVerifyError>> {
  return adminMfaAction("mfaVerify", mfaVerifyInput, input, verifyAdminMfa);
}
