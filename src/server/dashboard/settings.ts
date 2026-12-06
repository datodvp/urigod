import "server-only";
import type { ActionResult } from "@/lib/dashboard-contract";
import { normalizeGeorgianPhone } from "@/lib/phone";
import { shopSettingsSchema } from "@/lib/shop-settings";
import { userDb } from "../db/server";
import { fail, ownerAction } from "./action";
import { isCheckViolation } from "./db-errors";
import { saveShopProfileInput } from "./schemas";

/*
 * Shop profile and booking settings. The owner's column grant on shops only
 * allows name, logo_url, address, phone, settings; slug, custom_domain and
 * status belong to the super admin.
 */

export function saveShopProfile(raw: unknown): Promise<ActionResult<void, "invalid_phone">> {
  return ownerAction("saveShopProfile", saveShopProfileInput, raw, async ({ shop }, input) => {
    let phone: string | null = null;
    if (input.phone) {
      phone = normalizeGeorgianPhone(input.phone);
      if (!phone) return fail("invalid_phone");
    }
    const db = await userDb();
    const { data, error } = await db
      .from("shops")
      .update({ name: input.name, address: input.address ?? null, phone })
      .eq("id", shop.id)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (error) {
      if (isCheckViolation(error)) return fail("invalid_input");
      throw error;
    }
    if (!data) return fail("not_found");
    return { ok: true };
  });
}

/** Replaces the whole settings object (validated in TS and by shop_settings_valid()). */
export function saveShopSettings(raw: unknown): Promise<ActionResult> {
  return ownerAction("saveShopSettings", shopSettingsSchema, raw, async ({ shop }, settings) => {
    const db = await userDb();
    const { data, error } = await db
      .from("shops")
      .update({ settings })
      .eq("id", shop.id)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (error) {
      if (isCheckViolation(error)) return fail("invalid_input");
      throw error;
    }
    if (!data) return fail("not_found");
    return { ok: true };
  });
}
