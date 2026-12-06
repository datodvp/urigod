import "server-only";
import { z } from "zod";
import type { InviteLink } from "@/lib/admin-contract";

/**
 * Lifetime of an owner invite / password link. Mirrors GoTrue's otp_expiry
 * (86400 s in supabase/config.jsonc; set the same value in the production
 * Supabase dashboard). The DB enforces it; this value is only shown.
 */
export const INVITE_LINK_TTL_MS = 24 * 60 * 60 * 1000;

/** Email as stored in auth.users: trimmed, lowercased, valid, ≤ 254 chars. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export function normalizeEmail(raw: string): string | null {
  const r = emailSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/**
 * The one-time link the admin copies to the owner (decision D-29: no email is
 * sent). It never uses GoTrue's action_link (implicit flow, tokens in the URL
 * fragment); it points at the dashboard's own route, which verifies the hashed
 * token server-side (verifyOtp) and sets the session cookies:
 *
 *   {appUrl}/auth/confirm?token_hash={hashed_token}&type=invite|recovery
 *
 * Never log the result.
 */
export function buildInviteLink(p: {
  appUrl: string;
  hashedToken: string;
  type: "invite" | "recovery";
  now: Date;
}): InviteLink {
  const q = new URLSearchParams({ token_hash: p.hashedToken, type: p.type });
  return {
    link: `${p.appUrl}/auth/confirm?${q.toString()}`,
    kind: p.type,
    expiresAt: new Date(p.now.getTime() + INVITE_LINK_TTL_MS).toISOString(),
  };
}
