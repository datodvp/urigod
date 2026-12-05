import "server-only";
import { createHmac, randomInt } from "node:crypto";

/** One UCS-2 SMS segment (Georgian script forces UCS-2). */
export const OTP_SMS_MAX_CHARS = 70;

const CODE_RE = /^[0-9]{4}$/;

/** A uniformly random 4-digit code, "0000"–"9999". */
export function generateOtpCode(random: (min: number, max: number) => number = randomInt): string {
  return String(random(0, 10_000)).padStart(4, "0");
}

export function isOtpCode(value: string): boolean {
  return CODE_RE.test(value);
}

/** HMAC-SHA256(secret, phone + ":" + code), hex. Only this is stored. */
export function hashOtpCode(secret: string, phone: string, code: string): string {
  return createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");
}

/** `${shopName}: თქვენი კოდია ${code}`, shop name trimmed to keep one segment. */
export function otpSmsText(shopName: string, code: string): string {
  const body = `თქვენი კოდია ${code}`;
  const name = shopName.trim();
  if (!name) return body;
  const room = OTP_SMS_MAX_CHARS - body.length - 2; // ": "
  let cut = "";
  for (const ch of name) {
    if (cut.length + ch.length > room) break;
    cut += ch;
  }
  cut = cut.trim();
  return cut ? `${cut}: ${body}` : body;
}
