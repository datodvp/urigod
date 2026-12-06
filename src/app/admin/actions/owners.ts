"use server";

import type {
  ActionResult,
  InviteLink,
  InviteOwnerError,
  InviteOwnerInput,
  OwnerRefInput,
} from "@/lib/admin-contract";
import { adminAction } from "@/server/admin/action";
import { inviteOwner, ownerAccessLink, removeOwner } from "@/server/admin/owners";
import { inviteOwnerInput, ownerRefInput } from "@/server/admin/schemas";

/*
 * Super admin owner Server Actions. Contract: src/lib/admin-contract.ts.
 * Links are returned to the admin only (D-29: no email); never logged.
 */

export async function inviteOwnerAction(
  input: InviteOwnerInput,
): Promise<ActionResult<InviteLink, InviteOwnerError>> {
  return adminAction("inviteOwner", inviteOwnerInput, input, (_admin, i) =>
    inviteOwner(i.shopId, i.email),
  );
}

export async function ownerAccessLinkAction(
  input: OwnerRefInput,
): Promise<ActionResult<InviteLink, "not_allowed">> {
  return adminAction("ownerAccessLink", ownerRefInput, input, (_admin, i) =>
    ownerAccessLink(i.shopId, i.userId),
  );
}

export async function removeOwnerAction(
  input: OwnerRefInput,
): Promise<ActionResult<void, "last_owner">> {
  return adminAction("removeOwner", ownerRefInput, input, (_admin, i) =>
    removeOwner(i.shopId, i.userId),
  );
}
