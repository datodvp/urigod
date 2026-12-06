import { describe, expect, it } from "vitest";
import { mediaObjectPath, readWebpSize, validateWebpUpload } from "./image";

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];

function riff(chunk: string, payload: number[]): Uint8Array {
  const body = [...ascii("WEBP"), ...ascii(chunk), ...u32(payload.length), ...payload];
  return new Uint8Array([...ascii("RIFF"), ...u32(body.length), ...body]);
}

/** Lossy: frame tag (3) + start code 9d 01 2a + 14-bit width/height. */
function vp8(w: number, h: number): Uint8Array {
  return riff("VP8 ", [
    0x10,
    0x02,
    0x00,
    0x9d,
    0x01,
    0x2a,
    w & 0xff,
    (w >> 8) & 0x3f,
    h & 0xff,
    (h >> 8) & 0x3f,
    0,
    0,
  ]);
}

/** Lossless: 0x2f + (w-1) 14 bits + (h-1) 14 bits, little-endian bit order. */
function vp8l(w: number, h: number): Uint8Array {
  const bits = (w - 1) | ((h - 1) << 14);
  return riff("VP8L", [0x2f, ...u32(bits), 0, 0, 0, 0, 0]);
}

/** Extended: flags (4) + canvas (w-1) 24 bits + (h-1) 24 bits. */
function vp8x(w: number, h: number): Uint8Array {
  const a = w - 1;
  const b = h - 1;
  return riff("VP8X", [
    0,
    0,
    0,
    0,
    a & 0xff,
    (a >> 8) & 0xff,
    (a >> 16) & 0xff,
    b & 0xff,
    (b >> 8) & 0xff,
    (b >> 16) & 0xff,
  ]);
}

describe("readWebpSize", () => {
  it("reads lossy, lossless and extended headers", () => {
    expect(readWebpSize(vp8(256, 200))).toEqual({ width: 256, height: 200 });
    expect(readWebpSize(vp8l(120, 256))).toEqual({ width: 120, height: 256 });
    expect(readWebpSize(vp8x(256, 256))).toEqual({ width: 256, height: 256 });
    expect(readWebpSize(vp8x(1, 1))).toEqual({ width: 1, height: 1 });
  });

  it("rejects non-WebP bytes and truncated headers", () => {
    expect(readWebpSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull(); // PNG
    const wav = vp8(10, 10);
    wav.set(ascii("WAVE"), 8);
    expect(readWebpSize(wav)).toBeNull();
    expect(readWebpSize(vp8(10, 10).slice(0, 25))).toBeNull();
    expect(readWebpSize(riff("ABCD", new Array(12).fill(0)))).toBeNull();
  });

  it("rejects a lossy frame without the start code and a lossless one without its signature", () => {
    const bad = vp8(10, 10);
    bad[23] = 0;
    expect(readWebpSize(bad)).toBeNull();
    const badL = vp8l(10, 10);
    badL[20] = 0;
    expect(readWebpSize(badL)).toBeNull();
  });

  it("rejects a zero-size lossy frame", () => {
    expect(readWebpSize(vp8(0, 10))).toBeNull();
  });
});

describe("validateWebpUpload", () => {
  const ok = { type: "image/webp", bytes: vp8(256, 256) };

  it("accepts a small square WebP", () => {
    expect(validateWebpUpload(ok)).toEqual({ ok: true });
  });

  it("requires the image/webp content type", () => {
    expect(validateWebpUpload({ ...ok, type: "image/png" })).toEqual({
      ok: false,
      error: "invalid_image",
    });
    expect(validateWebpUpload({ ...ok, type: "" })).toEqual({ ok: false, error: "invalid_image" });
  });

  it("rejects empty and oversized files", () => {
    expect(validateWebpUpload({ type: "image/webp", bytes: new Uint8Array() })).toEqual({
      ok: false,
      error: "invalid_image",
    });
    const big = new Uint8Array(300 * 1024 + 1);
    big.set(vp8(10, 10));
    expect(validateWebpUpload({ type: "image/webp", bytes: big })).toEqual({
      ok: false,
      error: "too_large",
    });
  });

  it("accepts exactly the byte limit", () => {
    const max = new Uint8Array(300 * 1024);
    max.set(vp8(10, 10));
    expect(validateWebpUpload({ type: "image/webp", bytes: max })).toEqual({ ok: true });
  });

  it("rejects images larger than 256 px on either side", () => {
    expect(validateWebpUpload({ type: "image/webp", bytes: vp8(257, 10) })).toEqual({
      ok: false,
      error: "too_large",
    });
    expect(validateWebpUpload({ type: "image/webp", bytes: vp8x(10, 4000) })).toEqual({
      ok: false,
      error: "too_large",
    });
  });

  it("rejects a renamed PNG", () => {
    const png = new Uint8Array(64);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(validateWebpUpload({ type: "image/webp", bytes: png })).toEqual({
      ok: false,
      error: "invalid_image",
    });
  });
});

describe("mediaObjectPath", () => {
  const base = "http://127.0.0.1:54321";
  const shop = "00000000-0000-4000-8000-000000000001";

  it("returns the object path of our own shop's public media URL", () => {
    expect(
      mediaObjectPath(`${base}/storage/v1/object/public/media/${shop}/logo-abc.webp`, base, shop),
    ).toBe(`${shop}/logo-abc.webp`);
    expect(
      mediaObjectPath(`${base}/storage/v1/object/public/media/${shop}/staff/x-1.webp`, base, shop),
    ).toBe(`${shop}/staff/x-1.webp`);
  });

  it("ignores foreign URLs, other shops, other buckets and path tricks", () => {
    expect(mediaObjectPath("https://example.com/logo.webp", base, shop)).toBeNull();
    expect(
      mediaObjectPath(
        `${base}/storage/v1/object/public/media/00000000-0000-4000-8000-000000000002/logo.webp`,
        base,
        shop,
      ),
    ).toBeNull();
    expect(
      mediaObjectPath(`${base}/storage/v1/object/public/other/${shop}/logo.webp`, base, shop),
    ).toBeNull();
    expect(
      mediaObjectPath(
        `${base}/storage/v1/object/public/media/${shop}/../other/logo.webp`,
        base,
        shop,
      ),
    ).toBeNull();
    expect(mediaObjectPath(null, base, shop)).toBeNull();
  });

  it("tolerates a trailing slash on the Supabase URL", () => {
    expect(
      mediaObjectPath(
        `${base}/storage/v1/object/public/media/${shop}/logo-a.webp`,
        `${base}/`,
        shop,
      ),
    ).toBe(`${shop}/logo-a.webp`);
  });
});
