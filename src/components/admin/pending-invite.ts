import type { InviteLink } from "@/lib/admin-contract";

/*
 * Hands the invite result from "create shop" to the shop detail page after a
 * client-side navigation, so the link can be shown once. Kept in memory only
 * (a module variable): never in the URL, localStorage or sessionStorage,
 * since the link signs the owner in. A full reload drops it; the admin then
 * makes a new one with "access link".
 */
export interface PendingInvite {
  shopId: string;
  email: string;
  /** null when the invite failed (inviteFailed). */
  invite: InviteLink | null;
  inviteFailed: boolean;
  /** Why the invite failed (CreateShopResult.inviteError). */
  inviteError: string | null;
}

let pending: PendingInvite | null = null;

export function setPendingInvite(value: PendingInvite): void {
  pending = value;
}

/** Non-destructive read (safe in render / useState initializers, Strict Mode). */
export function peekPendingInvite(shopId: string): PendingInvite | null {
  return pending?.shopId === shopId ? pending : null;
}

export function clearPendingInvite(): void {
  pending = null;
}
