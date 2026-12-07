import "server-only";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/dashboard-contract";
import type { MfaEnrollError, MfaEnrollment, MfaVerifyError } from "@/lib/pilot-contract";
import { clientIpFrom, ipRateLimitKey } from "../client-ip";
import { userDb } from "../db/server";
import { fail } from "../dashboard/action";
import { firstBlockedRule } from "../rate-limit";
import { logActionError } from "../dashboard/db-errors";
import { adminMfaEnrollRules, adminMfaRules } from "../rate-limit-rules";
import type { SignedInAdmin } from "./admin";
import { mfaQrDataUrl, pickVerifyFactor } from "./mfa-logic";

/*
 * Super admin TOTP (Milestone 7, src/lib/pilot-contract.ts). Supabase Auth
 * MFA on the cookie-writing userDb() client, so a successful verify writes
 * the new aal2 session cookies on the Server Action response
 * (@supabase/ssr persists on MFA_CHALLENGE_VERIFIED). Callers are
 * src/app/admin/actions/mfa.ts via adminMfaAction (admin host, verified
 * session, platform_admins row; aal1 or aal2).
 *
 * The TOTP secret and QR code are returned to the admin only, never logged.
 */

const FRIENDLY_NAME = "Urigod admin";
const ISSUER = "Urigod";

/** GoTrue codes that mean "this code / challenge is not valid". */
const INVALID_CODE_ERRORS = new Set([
  "mfa_verification_failed",
  "mfa_challenge_expired",
  "mfa_verification_rejected",
  "mfa_factor_not_found",
]);

/**
 * Starts TOTP enrollment for the signed-in admin (the session's user; the
 * caller has already checked it is a platform admin via adminMfaAction).
 *   - Rate limit adminMfaEnrollRules (5 / user / 15 min) → "rate_limited"
 *     (M7 review, finding 5).
 *   - A verified TOTP factor already exists → "already_enrolled" (the UI
 *     shows the challenge instead).
 *   - Removes the caller's old UNVERIFIED TOTP factors first (abandoned
 *     enrollments; GoTrue allows deleting unverified factors at aal1, and a
 *     leftover one with the same friendly name would conflict).
 *   - mfa.enroll totp → factor id, QR code (re-encoded data URL), secret.
 */
export async function enrollAdminMfa(
  admin: SignedInAdmin,
): Promise<ActionResult<MfaEnrollment, MfaEnrollError>> {
  if (await firstBlockedRule(adminMfaEnrollRules(admin.userId))) return fail("rate_limited");

  const db = await userDb();
  const { data: factors, error: listError } = await db.auth.mfa.listFactors();
  if (listError) throw listError;
  if (factors.totp.length > 0) return fail("already_enrolled");

  for (const f of factors.all) {
    if (f.factor_type !== "totp" || f.status === "verified") continue;
    const { error } = await db.auth.mfa.unenroll({ factorId: f.id });
    if (error) throw error;
  }

  const { data, error } = await db.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: FRIENDLY_NAME,
    issuer: ISSUER,
  });
  if (error) {
    if (error.code === "mfa_verified_factor_exists") return fail("already_enrolled");
    throw error;
  }
  return {
    ok: true,
    data: { factorId: data.id, qrCode: mfaQrDataUrl(data.totp.qr_code), secret: data.totp.secret },
  };
}

/**
 * Verifies a 6-digit TOTP code (enrollment confirmation or sign-in
 * challenge) and upgrades this session to aal2.
 *   1. Rate limit adminMfaRules (IP 20 / 15 min, then user 5 / 15 min; every
 *      attempt counts) → "rate_limited".
 *   2. Factor (pickVerifyFactor): with a verified TOTP factor only verified
 *      ones count; the client's unverified factorId is accepted only while
 *      the caller has none (first enrollment). None → "invalid_code".
 *   3. mfa.challengeAndVerify. Wrong / expired code → "invalid_code";
 *      GoTrue 429 → "rate_limited". Verifying a new factor signs out the
 *      admin's other sessions (GoTrue behaviour).
 *   4. After confirming an enrollment, the caller's remaining unverified TOTP
 *      factors are removed (best effort, logged; M7 review, finding 4).
 */
export async function verifyAdminMfa(
  admin: SignedInAdmin,
  input: { factorId?: string; code: string },
): Promise<ActionResult<void, MfaVerifyError>> {
  const ipKey = ipRateLimitKey(clientIpFrom(await headers()));
  if (await firstBlockedRule(adminMfaRules({ ipKey, userId: admin.userId }))) {
    return fail("rate_limited");
  }

  const db = await userDb();
  const { data: factors, error: listError } = await db.auth.mfa.listFactors();
  if (listError) throw listError;
  const factorId = pickVerifyFactor(factors.all, input.factorId);
  if (!factorId) return fail("invalid_code");

  const { error } = await db.auth.mfa.challengeAndVerify({ factorId, code: input.code });
  if (error) {
    if (error.status === 429) return fail("rate_limited");
    // Codes only: other 4xx (e.g. mfa_totp_verify_not_enabled) are config
    // errors and must surface as "unknown" + a log line.
    if (error.code && INVALID_CODE_ERRORS.has(error.code)) return fail("invalid_code");
    throw error;
  }

  const leftovers = factors.all.filter(
    (f) => f.factor_type === "totp" && f.status !== "verified" && f.id !== factorId,
  );
  for (const f of leftovers) {
    const { error: unenrollError } = await db.auth.mfa.unenroll({ factorId: f.id });
    if (unenrollError) logActionError("mfaVerify.cleanup", unenrollError, "admin");
  }
  return { ok: true };
}
