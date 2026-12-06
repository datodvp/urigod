import "server-only";

/** How long after opening an invite / reset link the password may be set. */
export const LINK_SESSION_MAX_AGE_SEC = 15 * 60;

/** GoTrue `amr` methods that mean "signed in by a one-time email token". */
const LINK_METHODS = new Set(["otp", "recovery", "invite"]);

/**
 * True when the JWT's `amr` claim (authentication methods, [{ method,
 * timestamp }]) shows a sign-in by an invite / recovery link (verifyOtp) at
 * most LINK_SESSION_MAX_AGE_SEC ago (pure; `nowSec` in seconds). A normal
 * password session (method "password") is refused, so a stolen or unattended
 * owner session can't silently change the password (M6 review, finding 7).
 * Up to 60 s of clock skew into the future is tolerated.
 */
export function isFreshLinkSession(amr: unknown, nowSec: number): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (!entry || typeof entry !== "object") return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || !LINK_METHODS.has(method)) return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;
    const age = nowSec - timestamp;
    return age >= -60 && age <= LINK_SESSION_MAX_AGE_SEC;
  });
}
