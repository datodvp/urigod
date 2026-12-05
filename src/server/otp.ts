import "server-only";
import type { RequestOtpResult, VerifyOtpResult } from "@/lib/booking-contract";
import { maskPhone, maskPhonesIn, normalizeGeorgianMobile } from "@/lib/phone";
import { ipRateLimitKey } from "./client-ip";
import { adminDb } from "./db/admin";
import { serverEnv } from "./env";
import { generateOtpCode, hashOtpCode, isOtpCode, otpSmsText } from "./otp-code";
import { firstBlockedRule } from "./rate-limit";
import { isGlobalSmsRule, otpSendRules, otpVerifyRules } from "./rate-limit-rules";
import { getSmsProvider } from "./sms";

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_RESEND_AFTER_SEC = 60;

/**
 * Sends a 4-digit code by SMS. Rate limits (see otpSendRules, checked in this
 * order): platform 300/hour and 2000/day, shop 60/hour, IP bucket 20/hour
 * (unknown IPs share one bucket), phone 1/60 s, 5/hour, 10/day. Only the HMAC
 * of the code is stored. Neither the code nor the full number is logged here
 * (the dev console SMS provider prints them).
 */
export async function requestOtp(
  params: { phone: string; ip: string | null; shopId: string; shopName: string },
  now: Date = new Date(),
): Promise<RequestOtpResult> {
  const phone = normalizeGeorgianMobile(params.phone);
  if (!phone) return { ok: false, error: "invalid_phone" };

  const blocked = await firstBlockedRule(
    otpSendRules({ shopId: params.shopId, ipKey: ipRateLimitKey(params.ip), phone }),
  );
  if (blocked) {
    if (isGlobalSmsRule(blocked)) {
      console.error(
        `ALERT: SMS global cap reached (${blocked.key}: ${blocked.max} per ${blocked.windowSec}s); OTP SMS are blocked for every shop`,
      );
    }
    return { ok: false, error: "rate_limited" };
  }

  const code = generateOtpCode();
  const { error } = await adminDb()
    .from("otp_codes")
    .insert({
      phone,
      code_hash: hashOtpCode(serverEnv().OTP_SECRET, phone, code),
      expires_at: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    });
  if (error) throw error;

  try {
    await getSmsProvider().send(phone, otpSmsText(params.shopName, code));
  } catch (e) {
    console.error("OTP SMS failed", {
      phone: maskPhone(phone),
      // Provider messages may echo the number or the text; redact both.
      error:
        e instanceof Error ? maskPhonesIn(e.message).replaceAll(code, "••••") : "unknown error",
    });
    return { ok: false, error: "sms_failed" };
  }
  return { ok: true, phone, resendAfterSec: OTP_RESEND_AFTER_SEC };
}

export type VerifyOtpOutcome =
  { ok: true; phone: string } | Extract<VerifyOtpResult, { ok: false }>;

type OtpVerifyStatus = "ok" | "invalid" | "expired" | "too_many_attempts" | "not_found";

/**
 * Checks a code with public.otp_verify (newest unconsumed code, max 5
 * attempts, consumed on success). Rate limits (otpVerifyRules): IP bucket
 * 30/hour (unknown IPs share one bucket), then phone 15/day regardless of IP.
 *
 * 'not_found' (no pending code, or it was already used) maps to
 * 'invalid_code': the UI shows "wrong code, request a new one" either way and
 * we don't reveal whether a code was ever sent to this number.
 */
export async function verifyOtp(params: {
  phone: string;
  code: string;
  ip: string | null;
}): Promise<VerifyOtpOutcome> {
  const phone = normalizeGeorgianMobile(params.phone);
  if (!phone || !isOtpCode(params.code)) return { ok: false, error: "invalid_input" };

  const blocked = await firstBlockedRule(
    otpVerifyRules({ ipKey: ipRateLimitKey(params.ip), phone }),
  );
  if (blocked) return { ok: false, error: "rate_limited" };

  const { data, error } = await adminDb().rpc("otp_verify", {
    p_phone: phone,
    p_code_hash: hashOtpCode(serverEnv().OTP_SECRET, phone, params.code),
  });
  if (error) throw error;

  switch (data as OtpVerifyStatus) {
    case "ok":
      return { ok: true, phone };
    case "expired":
      return { ok: false, error: "expired" };
    case "too_many_attempts":
      return { ok: false, error: "too_many_attempts" };
    case "invalid":
    case "not_found":
      return { ok: false, error: "invalid_code" };
    default:
      throw new Error(`otp_verify returned unexpected value: ${String(data)}`);
  }
}
