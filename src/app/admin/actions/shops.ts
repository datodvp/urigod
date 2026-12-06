"use server";

import type {
  ActionResult,
  CreateShopInput,
  CreateShopResult,
  SetShopStatusInput,
} from "@/lib/admin-contract";
import { adminAction } from "@/server/admin/action";
import { createShopInput, setShopStatusInput } from "@/server/admin/schemas";
import { createShop, setShopStatus } from "@/server/admin/shops";

/*
 * Super admin shop Server Actions. Contract: src/lib/admin-contract.ts.
 * Every action runs through adminAction (platform admin → Zod → run).
 */

export async function createShopAction(
  input: CreateShopInput,
): Promise<ActionResult<CreateShopResult, "slug_taken" | "slug_reserved">> {
  return adminAction("createShop", createShopInput, input, (_admin, i) => createShop(i));
}

export async function setShopStatusAction(input: SetShopStatusInput): Promise<ActionResult> {
  return adminAction("setShopStatus", setShopStatusInput, input, (_admin, i) => setShopStatus(i));
}
