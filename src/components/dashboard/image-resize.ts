"use client";

import { IMAGE_MAX_PX, UPLOAD_MAX_BYTES, type UploadError } from "@/lib/dashboard-contract";

/** Files above this are refused before decoding (phones shoot ~5–15 MB). */
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
const QUALITIES = [0.85, 0.7, 0.5];

export type ResizeResult = { ok: true; blob: Blob } | { ok: false; error: UploadError };

/**
 * Resizes an image in the browser to fit inside IMAGE_MAX_PX × IMAGE_MAX_PX
 * (aspect ratio kept, never upscaled) and encodes it as WebP (D-19), so the
 * server only ever receives small WebP files and no image service is needed.
 *
 * - createImageBitmap decodes (and applies EXIF orientation in current browsers);
 * - canvas.toBlob("image/webp", q) encodes; browsers that can't encode WebP
 *   return PNG instead → "invalid_image" (the server accepts WebP only);
 * - if the result is over UPLOAD_MAX_BYTES, lower qualities are tried, then
 *   "too_large".
 */
export async function resizeToWebp(file: File): Promise<ResizeResult> {
  if (!file.type.startsWith("image/")) return { ok: false, error: "invalid_image" };
  if (file.size > MAX_INPUT_BYTES) return { ok: false, error: "too_large" };

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, error: "invalid_image" };
  }

  try {
    const scale = Math.min(1, IMAGE_MAX_PX / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { ok: false, error: "invalid_image" };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);

    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality),
      );
      if (!blob || blob.type !== "image/webp") return { ok: false, error: "invalid_image" };
      if (blob.size <= UPLOAD_MAX_BYTES) return { ok: true, blob };
    }
    return { ok: false, error: "too_large" };
  } finally {
    bitmap.close();
  }
}
