"use server";

import type {
  ActionResult,
  SaveShopProfileInput,
  ShopSettings,
  UploadError,
} from "@/lib/dashboard-contract";
import { saveShopProfile, saveShopSettings } from "@/server/dashboard/settings";
import { removeLogo, uploadLogo } from "@/server/dashboard/uploads";

/*
 * Shop settings Server Actions. Contract: src/lib/dashboard-contract.ts.
 * Logic: src/server/dashboard/settings.ts and uploads.ts.
 */

export async function saveShopProfileAction(
  input: SaveShopProfileInput,
): Promise<ActionResult<void, "invalid_phone">> {
  return saveShopProfile(input);
}

export async function saveShopSettingsAction(settings: ShopSettings): Promise<ActionResult> {
  return saveShopSettings(settings);
}

/** FormData field "file" (WebP, ≤ 256×256, ≤ 300 KB). */
export async function uploadLogoAction(
  formData: FormData,
): Promise<ActionResult<{ url: string }, UploadError>> {
  return uploadLogo(formData);
}

export async function removeLogoAction(): Promise<ActionResult> {
  return removeLogo();
}
