import "server-only";
import type { InviteOwnerError } from "@/lib/admin-contract";

/** One row of public.admin_user_by_email(p_email) (service role). */
export interface UserByEmail {
  user_id: string;
  password_set: boolean;
  is_platform_admin: boolean;
  /** Shops the user owns (shop_members role 'owner'). */
  shop_ids: string[] | null;
}

export type InviteDecision =
  | { kind: "new" }
  | { kind: "refuse"; error: InviteOwnerError }
  | { kind: "existing"; userId: string; needsLink: boolean };

/**
 * What inviteOwner does for an email (pure, M6 review findings 1 and 6):
 *   unknown email            → create the user + invite link
 *   platform admin           → "not_allowed" (no owner flow may ever produce a
 *                              link that sets an admin's password)
 *   owner of this shop       → "already_owner"
 *   owner of another shop    → "owner_of_other_shop" (v1: one shop per owner;
 *                              the dashboard has no shop switcher)
 *   other existing account   → add the membership; a link only if it has no
 *                              password yet
 */
export function inviteDecision(user: UserByEmail | null, shopId: string): InviteDecision {
  if (!user) return { kind: "new" };
  if (user.is_platform_admin) return { kind: "refuse", error: "not_allowed" };
  const shops = user.shop_ids ?? [];
  if (shops.includes(shopId)) return { kind: "refuse", error: "already_owner" };
  if (shops.length > 0) return { kind: "refuse", error: "owner_of_other_shop" };
  return { kind: "existing", userId: user.user_id, needsLink: !user.password_set };
}
