import { z } from "zod";
import type { AdminMfaState } from "@/lib/pilot-contract";

/*
 * Pure helpers for admin MFA (TOTP). The I/O lives in ./mfa.ts.
 */

/** adminMfaVerifyAction input: exactly 6 ASCII digits (surrounding spaces trimmed). */
export const mfaVerifyInput = z.object({
  factorId: z.uuid().optional(),
  code: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/),
});

/**
 * MFA state of a signed-in platform admin from the JWT `aal` claim and
 * whether they have a verified TOTP factor.
 */
export function adminMfaStateFor(aal: unknown, hasVerifiedTotp: boolean): AdminMfaState | null {
  if (aal === "aal2") return "done";
  if (aal === "aal1") return hasVerifiedTotp ? "challenge" : "enroll";
  return null;
}

export interface FactorLike {
  id: string;
  factor_type: string;
  status: string;
}

/**
 * Which factor to verify (null → nothing to verify → "invalid_code").
 *   - The caller has a verified TOTP factor: only verified factors count. A
 *     client-sent id is used if it is one of them, else the first verified
 *     one. A client-sent UNVERIFIED id is ignored (M7 review, finding 4:
 *     otherwise a stolen aal1 session plus a fresh enrollment could reach
 *     aal2 with a factor the attacker controls).
 *   - No verified TOTP factor yet (first enrollment): the client's id, if it
 *     is one of the caller's own unverified TOTP factors.
 */
export function pickVerifyFactor(
  factors: readonly FactorLike[],
  clientFactorId: string | undefined,
): string | null {
  const totp = factors.filter((f) => f.factor_type === "totp");
  const verified = totp.filter((f) => f.status === "verified");
  if (verified.length > 0) {
    return verified.find((f) => f.id === clientFactorId)?.id ?? verified[0].id;
  }
  return totp.find((f) => f.id === clientFactorId)?.id ?? null;
}

const SVG_PREFIX = /^data:image\/svg\+xml;[^,]*,/;

/**
 * supabase-js returns the QR code as `data:image/svg+xml;utf-8,<svg …>` with
 * the markup unencoded, which breaks in <img src> on "#" (fill colours).
 * Re-encode it as a proper data URL.
 */
export function mfaQrDataUrl(qr: string): string {
  const svg = qr.replace(SVG_PREFIX, "");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
