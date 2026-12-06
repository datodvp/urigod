import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { UPLOAD_MAX_BYTES, type ActionResult, type UploadError } from "@/lib/dashboard-contract";
import { adminDb } from "../db/admin";
import { userDb } from "../db/server";
import { serverEnv } from "../env";
import { fail, ownerAction } from "./action";
import { logActionError } from "./db-errors";
import { MEDIA_BUCKET, mediaObjectPath, validateWebpUpload } from "./image";
import type { Owner } from "./owner";

/*
 * Logo and staff photo uploads.
 *
 * Pipeline: browser resizes to ≤ 256×256 WebP → FormData "file" →
 * validateWebpUpload (type, ≤ 300 KB, RIFF/WEBP header, ≤ 256 px) →
 * Storage bucket "media" via the service role at a server-built path under
 * the owner's shop id → public URL saved in shops.logo_url / staff.photo_url
 * with the owner's RLS session → previous object deleted (best effort, only
 * if it is in our bucket under this shop's folder).
 *
 * The service role is used for Storage only because the bucket has no owner
 * policies; the path is always built from the shop id resolved from the
 * owner's membership, never from client input.
 */

const fileField = z.instanceof(Blob);
const logoForm = z.object({ file: fileField });
const staffPhotoForm = z.object({ staffId: z.uuid(), file: fileField });

function formFields(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!(raw instanceof FormData)) return {};
  return Object.fromEntries(keys.map((k) => [k, raw.get(k) ?? undefined]));
}

async function checkedBytes(
  file: Blob,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: UploadError }> {
  // Reject before buffering anything big (Server Actions cap bodies at 1 MB anyway).
  if (file.size > UPLOAD_MAX_BYTES) return { ok: false, error: "too_large" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateWebpUpload({ type: file.type, bytes });
  return check.ok ? { ok: true, bytes } : check;
}

const storage = () => adminDb().storage.from(MEDIA_BUCKET);

async function putObject(path: string, bytes: Uint8Array): Promise<string> {
  const { error } = await storage().upload(path, bytes, {
    contentType: "image/webp",
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw error;
  return storage().getPublicUrl(path).data.publicUrl;
}

/** Deletes a stored object if `url` points into this shop's folder of our bucket. Never throws. */
async function removeOwnObject(owner: Owner, url: string | null, keep?: string): Promise<void> {
  const path = mediaObjectPath(url, serverEnv().NEXT_PUBLIC_SUPABASE_URL, owner.shop.id);
  if (!path || path === keep) return;
  try {
    const { error } = await storage().remove([path]);
    if (error) throw error;
  } catch (e) {
    logActionError("removeMediaObject", e);
  }
}

const token = () => randomBytes(8).toString("hex");

// --- Logo ------------------------------------------------------------------

export function uploadLogo(raw: unknown): Promise<ActionResult<{ url: string }, UploadError>> {
  return ownerAction("uploadLogo", logoForm, formFields(raw, ["file"]), async (owner, input) => {
    const file = await checkedBytes(input.file);
    if (!file.ok) return file;

    const db = await userDb();
    const { data: current, error } = await db
      .from("shops")
      .select("logo_url")
      .eq("id", owner.shop.id)
      .maybeSingle<{ logo_url: string | null }>();
    if (error) throw error;
    if (!current) return fail("not_found");

    const path = `${owner.shop.id}/logo-${token()}.webp`;
    const url = await putObject(path, file.bytes);
    const { data: saved, error: saveError } = await db
      .from("shops")
      .update({ logo_url: url })
      .eq("id", owner.shop.id)
      .select("id")
      .maybeSingle<{ id: string }>();
    if (saveError || !saved) {
      await removeOwnObject(owner, url);
      if (saveError) throw saveError;
      return fail("not_found");
    }
    await removeOwnObject(owner, current.logo_url, path);
    return { ok: true, data: { url } };
  });
}

export function removeLogo(): Promise<ActionResult> {
  return ownerAction("removeLogo", z.undefined(), undefined, async (owner) => {
    const db = await userDb();
    const { data: current, error } = await db
      .from("shops")
      .select("logo_url")
      .eq("id", owner.shop.id)
      .maybeSingle<{ logo_url: string | null }>();
    if (error) throw error;
    if (!current) return fail("not_found");
    const { error: saveError } = await db
      .from("shops")
      .update({ logo_url: null })
      .eq("id", owner.shop.id);
    if (saveError) throw saveError;
    await removeOwnObject(owner, current.logo_url);
    return { ok: true };
  });
}

// --- Staff photo -----------------------------------------------------------

export function uploadStaffPhoto(
  raw: unknown,
): Promise<ActionResult<{ url: string }, UploadError>> {
  return ownerAction(
    "uploadStaffPhoto",
    staffPhotoForm,
    formFields(raw, ["staffId", "file"]),
    async (owner, input) => {
      const file = await checkedBytes(input.file);
      if (!file.ok) return file;

      // The staff member must belong to the owner's shop before anything is stored.
      const db = await userDb();
      const { data: staff, error } = await db
        .from("staff")
        .select("photo_url")
        .eq("shop_id", owner.shop.id)
        .eq("id", input.staffId)
        .maybeSingle<{ photo_url: string | null }>();
      if (error) throw error;
      if (!staff) return fail("not_found");

      const path = `${owner.shop.id}/staff/${input.staffId}-${token()}.webp`;
      const url = await putObject(path, file.bytes);
      const { data: saved, error: saveError } = await db
        .from("staff")
        .update({ photo_url: url })
        .eq("shop_id", owner.shop.id)
        .eq("id", input.staffId)
        .select("id")
        .maybeSingle<{ id: string }>();
      if (saveError || !saved) {
        await removeOwnObject(owner, url);
        if (saveError) throw saveError;
        return fail("not_found");
      }
      await removeOwnObject(owner, staff.photo_url, path);
      return { ok: true, data: { url } };
    },
  );
}

export function removeStaffPhoto(raw: unknown): Promise<ActionResult> {
  return ownerAction(
    "removeStaffPhoto",
    z.object({ staffId: z.uuid() }),
    raw,
    async (owner, input) => {
      const db = await userDb();
      const { data: staff, error } = await db
        .from("staff")
        .select("photo_url")
        .eq("shop_id", owner.shop.id)
        .eq("id", input.staffId)
        .maybeSingle<{ photo_url: string | null }>();
      if (error) throw error;
      if (!staff) return fail("not_found");
      const { error: saveError } = await db
        .from("staff")
        .update({ photo_url: null })
        .eq("shop_id", owner.shop.id)
        .eq("id", input.staffId);
      if (saveError) throw saveError;
      await removeOwnObject(owner, staff.photo_url);
      return { ok: true };
    },
  );
}
