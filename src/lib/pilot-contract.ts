/**
 * Milestone 7 (pilot polish) contract: admin MFA, owner password change,
 * reminder job heartbeat and health check. Types only, safe for client code.
 * The full plan is in docs/roadmap.md "Milestone 7".
 */
import type { ActionResult } from "@/lib/dashboard-contract";

export type { ActionResult };

// ---------------------------------------------------------------------------
// Admin MFA (TOTP)   (src/server/admin/mfa.ts, src/app/admin/actions/mfa.ts)
//
// Every platform admin must use an authenticator app. Supabase Auth TOTP
// (supabase/config.jsonc auth.mfa.totp enroll/verify enabled).
//   - getPlatformAdmin() returns an admin only when the JWT claim aal = "aal2"
//     (password + TOTP in this session). Everything admin (pages, actions)
//     keeps using getPlatformAdmin / requirePlatformAdmin, so it all needs aal2.
//   - getAdminMfaState() (server): for a signed-in platform admin on the admin
//     host whose session is still aal1 → "enroll" (no verified TOTP factor)
//     or "challenge" (has one); aal2 → "done"; anything else → null.
//   - requirePlatformAdmin(): aal1 admin → redirect("/mfa"); no admin → /login.
//   - Route "/mfa" (admin host, outside the (app) layout): shows enroll or
//     challenge by getAdminMfaState(); "done" → redirect("/"); null → /login.
//   - After a successful password sign-in the admin login form goes to /mfa.
//
//   adminMfaEnrollAction() → ActionResult<MfaEnrollment, MfaEnrollError>
//     Signed-in platform admin with aal1 only. Rate limit adminMfaEnrollRules
//     (per user 5 / 15 min) → "rate_limited". Removes their old UNVERIFIED
//     TOTP factors first (abandoned enrollments), then mfa.enroll totp
//     (friendlyName "Urigod admin", issuer "Urigod"). "already_enrolled" when a
//     verified factor exists (use the challenge instead).
//   adminMfaVerifyAction({ factorId?, code }) → ActionResult<void, MfaVerifyError>
//     code: 6 digits. factorId: the enrollment's id during enroll; omitted on
//     challenge (the server uses the admin's verified TOTP factor; a client
//     factorId must belong to the caller, and an unverified one is accepted
//     only while the caller has no verified factor). mfa.challengeAndVerify on
//     the cookie-writing client → the session becomes aal2; after confirming
//     an enrollment the caller's other unverified factors are removed.
//     Rate limit adminMfaRules (per user 5 / 15 min, per IP 20 / 15 min) →
//     "rate_limited". Wrong / expired code → "invalid_code".
//   Lost phone: no self-service recovery (one admin, pilot). Documented SQL
//   in docs/features/super-admin.md deletes the factor so the admin enrolls again.
// ---------------------------------------------------------------------------

export type AdminMfaState = "enroll" | "challenge" | "done";

export interface MfaEnrollment {
  factorId: string;
  /** SVG markup of the QR code as a data: URL (from Supabase), for <img src>. */
  qrCode: string;
  /** Base32 secret for manual entry in the authenticator app. */
  secret: string;
}

export interface MfaVerifyInput {
  factorId?: string;
  code: string;
}

export type MfaEnrollError = "already_enrolled" | "rate_limited";

export type MfaVerifyError = "invalid_code" | "rate_limited";

// ---------------------------------------------------------------------------
// Owner password change   (src/server/dashboard/password.ts,
//                          src/app/dashboard/actions/password.ts)
//   changePasswordAction({ currentPassword, newPassword })
//     → ActionResult<void, ChangePasswordError>
//   Signed-in owner (ownerAction / getOwner). Steps:
//     1. Zod: newPassword PASSWORD_MIN_LENGTH chars … 72 UTF-8 bytes;
//        currentPassword 1 … 72 bytes → "invalid_input".
//     2. Rate limit changePasswordRules (per user 5 / hour) → "rate_limited".
//     3. auth.updateUser({ password: newPassword, current_password }) on the
//        owner's session. GoTrue checks the current password itself
//        (auth.email.require_current_password, M7 review): wrong →
//        "wrong_password"; weak_password → "weak_password";
//        same_password → "same_password".
//   Other devices stay signed in (Supabase default); documented as a gap.
//   UI: a "Change password" card on /settings (dashboard).
// ---------------------------------------------------------------------------

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export type ChangePasswordError =
  "wrong_password" | "weak_password" | "same_password" | "rate_limited";

// ---------------------------------------------------------------------------
// Reminder job heartbeat   (table public.job_heartbeats, service role only)
//   POST /api/cron/reminders records { job: "reminders", last_ok_at: now }
//   after every run that got past auth and config checks (even with 0 SMS).
//   getJobHealth() (src/server/heartbeat.ts) → JobHealth.
//   Stale = never ran, or last_ok_at older than HEARTBEAT_STALE_MINUTES.
//   - Admin: a red banner in the (app) layout when stale.
//   - GET /api/health (any host, no auth, no-store): 200 {"ok":true} when
//     fresh, 503 {"ok":false} when stale or the DB fails. Reveals nothing else.
//     For a free external uptime monitor (docs/deployment.md).
// ---------------------------------------------------------------------------

export const HEARTBEAT_STALE_MINUTES = 15;

export interface JobHealth {
  job: "reminders";
  lastOkAt: string | null;
  stale: boolean;
}
