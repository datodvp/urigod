import "server-only";
import { IMAGE_MAX_PX, UPLOAD_MAX_BYTES, type UploadError } from "@/lib/dashboard-contract";

/**
 * Upload checks for logos and staff photos (pure, no I/O).
 *
 * The browser resizes images to ≤ 256×256 WebP before upload. The server does
 * not trust that: it checks the declared type, the byte size, the RIFF/WEBP
 * signature, and the pixel size from the bitstream header. It does not decode
 * the image; a file that passes is at worst a broken picture, which is served
 * as image/webp from the Storage bucket and cannot run code.
 */

export const MEDIA_BUCKET = "media";

const ascii = (b: Uint8Array, at: number, s: string) =>
  [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

const u16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u24 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);

/**
 * Width/height from a WebP header, or null if the bytes are not a WebP we can
 * read. Layout: "RIFF" size "WEBP", then the first chunk at byte 12:
 *   "VP8 "  lossy:     frame tag (3 bytes) at 20, start code 9d 01 2a at 23,
 *                      14-bit width at 26, 14-bit height at 28;
 *   "VP8L"  lossless:  signature 0x2f at 20, then (w-1) and (h-1) as 14 bits each;
 *   "VP8X"  extended:  flags at 20, canvas (w-1) and (h-1) as 24 bits at 24 / 27.
 */
export function readWebpSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 30 || !ascii(b, 0, "RIFF") || !ascii(b, 8, "WEBP")) return null;

  if (ascii(b, 12, "VP8 ")) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    const width = u16(b, 26) & 0x3fff;
    const height = u16(b, 28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f) return null;
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (ascii(b, 12, "VP8X")) {
    return { width: u24(b, 24) + 1, height: u24(b, 27) + 1 };
  }
  return null;
}

export type UploadCheck = { ok: true } | { ok: false; error: UploadError };

/** All checks for an uploaded image file. */
export function validateWebpUpload(file: { type: string; bytes: Uint8Array }): UploadCheck {
  if (file.type !== "image/webp" || file.bytes.length === 0) {
    return { ok: false, error: "invalid_image" };
  }
  if (file.bytes.length > UPLOAD_MAX_BYTES) return { ok: false, error: "too_large" };
  const size = readWebpSize(file.bytes);
  if (!size) return { ok: false, error: "invalid_image" };
  if (size.width > IMAGE_MAX_PX || size.height > IMAGE_MAX_PX) {
    return { ok: false, error: "too_large" };
  }
  return { ok: true };
}

const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;

/**
 * The Storage object path behind a public media URL, only if it is in our
 * bucket AND under this shop's folder; otherwise null. Used to delete the
 * previous logo/photo without ever touching another shop's files or a URL
 * that was set by hand (e.g. the seed).
 */
export function mediaObjectPath(
  url: string | null,
  supabaseUrl: string,
  shopId: string,
): string | null {
  if (!url) return null;
  const prefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${MEDIA_BUCKET}/`;
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length);
  const segments = path.split("/");
  if (segments[0] !== shopId || segments.length < 2) return null;
  if (!segments.every((s) => SAFE_SEGMENT.test(s) && s !== "..")) return null;
  return path;
}
