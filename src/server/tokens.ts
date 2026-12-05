import "server-only";
import { createHash, randomBytes } from "node:crypto";

const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** public.bookings.cancel_token default: encode(gen_random_bytes(24), 'hex'). */
const CANCEL_TOKEN_RE = /^[0-9a-f]{48}$/;

/** 32 random bytes, base64url. Lives only in the device cookie. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function isSessionToken(value: string): boolean {
  return SESSION_TOKEN_RE.test(value);
}

export function isCancelToken(value: string): boolean {
  return CANCEL_TOKEN_RE.test(value);
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
