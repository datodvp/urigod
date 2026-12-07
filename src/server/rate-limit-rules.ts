import "server-only";

/**
 * Rate-limit policy (pure). public.rate_limit_hit counts fixed windows keyed
 * by (key, window start), so every window length gets its own key.
 *
 * Rules are checked in order and checking stops at the first one that is over
 * its limit, so later rules are not charged. Cheap shared buckets therefore go
 * first: an attacker blocked by the global, shop or IP cap never burns the
 * victim's per-phone quota.
 */
export interface RateLimitRule {
  key: string;
  windowSec: number;
  max: number;
}

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86_400;

const SMS_GLOBAL_PREFIX = "sms:global:";

/**
 * Sending an OTP SMS (costs money):
 *   platform 300/hour and 2000/day, shop 60/hour, IP bucket 20/hour,
 *   phone 1/60 s, 5/hour, 10/day.
 * `ipKey` comes from ipRateLimitKey (IPv6 /64 buckets, shared "ip:unknown").
 */
export function otpSendRules(p: { shopId: string; ipKey: string; phone: string }): RateLimitRule[] {
  return [
    { key: `${SMS_GLOBAL_PREFIX}1h`, windowSec: HOUR, max: 300 },
    { key: `${SMS_GLOBAL_PREFIX}1d`, windowSec: DAY, max: 2000 },
    { key: `sms:shop:${p.shopId}`, windowSec: HOUR, max: 60 },
    { key: `otp:send:1h:${p.ipKey}`, windowSec: HOUR, max: 20 },
    { key: `otp:send:60s:phone:${p.phone}`, windowSec: MINUTE, max: 1 },
    { key: `otp:send:1h:phone:${p.phone}`, windowSec: HOUR, max: 5 },
    { key: `otp:send:1d:phone:${p.phone}`, windowSec: DAY, max: 10 },
  ];
}

/** Checking a code: IP bucket 30/hour, then phone 15/day regardless of IP. */
export function otpVerifyRules(p: { ipKey: string; phone: string }): RateLimitRule[] {
  return [
    { key: `otp:verify:1h:${p.ipKey}`, windowSec: HOUR, max: 30 },
    { key: `otp:verify:1d:phone:${p.phone}`, windowSec: DAY, max: 15 },
  ];
}

/**
 * Manual bookings by a shop owner: 200 per shop per day. Bounds the SMS cost
 * of reminders (one per booking) if an owner account is abused.
 */
export function manualBookingRules(shopId: string): RateLimitRule[] {
  return [{ key: `booking:manual:1d:shop:${shopId}`, windowSec: DAY, max: 200 }];
}

/**
 * Reminder SMS (one per booking, sent by the reminder job): platform
 * 5000/day, then shop 500/day. Separate from the OTP buckets so a reminder
 * burst cannot block OTP codes and vice versa. A hit means something is wrong
 * (bulk fake bookings or a bug), so the job logs ALERT and skips the SMS.
 */
export function reminderSmsRules(shopId: string): RateLimitRule[] {
  return [
    { key: "sms:reminder:global:1d", windowSec: DAY, max: 5000 },
    { key: `sms:reminder:shop:${shopId}:1d`, windowSec: DAY, max: 500 },
  ];
}

/** Online booking attempts: 10 per customer per hour. */
export function bookingCreateRules(customerId: string): RateLimitRule[] {
  return [{ key: `booking:create:customer:${customerId}`, windowSec: HOUR, max: 10 }];
}

/**
 * Shop owner password sign-in (dashboard): IP bucket 10 per 15 minutes, then
 * the email 10 per hour regardless of IP (slows password guessing against one
 * account from many IPs). The IP rule goes first so an attacker blocked by it
 * does not lock the real owner out via the email bucket. Every attempt counts,
 * successful or not.
 */
export function ownerSignInRules(p: { ipKey: string; email: string }): RateLimitRule[] {
  return [
    { key: `login:15m:${p.ipKey}`, windowSec: 15 * MINUTE, max: 10 },
    { key: `login:1h:email:${p.email.trim().toLowerCase()}`, windowSec: HOUR, max: 10 },
  ];
}

/**
 * Super admin password sign-in (admin host): IP 10 per 15 minutes, then the
 * email 5 per hour. Separate keys from ownerSignInRules, so owners and the
 * admin never share a bucket; stricter per email because an admin account
 * reaches every shop.
 */
export function adminSignInRules(p: { ipKey: string; email: string }): RateLimitRule[] {
  return [
    { key: `admin-login:15m:${p.ipKey}`, windowSec: 15 * MINUTE, max: 10 },
    { key: `admin-login:1h:email:${p.email.trim().toLowerCase()}`, windowSec: HOUR, max: 5 },
  ];
}

/**
 * Setting a password after an invite / reset link (dashboard): 10 per signed-in
 * user per hour. Light: the caller already proved the one-time link.
 */
export function setPasswordRules(userId: string): RateLimitRule[] {
  return [{ key: `password:set:1h:user:${userId}`, windowSec: HOUR, max: 10 }];
}

/**
 * Owner password change from the dashboard (current password required):
 * 5 per signed-in user per hour. Every attempt counts, so the current
 * password can't be brute-forced through this form. Separate from
 * setPasswordRules (link-based).
 */
export function changePasswordRules(userId: string): RateLimitRule[] {
  return [{ key: `password:change:1h:user:${userId}`, windowSec: HOUR, max: 5 }];
}

/**
 * Super admin TOTP enroll / verify: IP 20 per 15 minutes, then the admin user
 * 5 per 15 minutes. A 6-digit code has 10^6 values, so 5 tries per 15 min
 * makes guessing hopeless. The IP rule goes first so an attacker blocked by it
 * can't burn the real admin's bucket. Every call counts.
 */
export function adminMfaRules(p: { ipKey: string; userId: string }): RateLimitRule[] {
  return [
    { key: `admin-mfa:15m:${p.ipKey}`, windowSec: 15 * MINUTE, max: 20 },
    { key: `admin-mfa:15m:user:${p.userId}`, windowSec: 15 * MINUTE, max: 5 },
  ];
}

/**
 * Super admin TOTP enrollment (creates a GoTrue factor each time): 5 per admin
 * user per 15 minutes. Own bucket, so enrolling never eats the verify quota
 * (M7 review, finding 5).
 */
export function adminMfaEnrollRules(userId: string): RateLimitRule[] {
  return [{ key: `admin-mfa-enroll:15m:user:${userId}`, windowSec: 15 * MINUTE, max: 5 }];
}

/**
 * Public availability queries (getAvailabilityAction: read-only, but several
 * DB queries each): per IP 120 per minute, then 2000 per hour. IP buckets
 * only: a shop or global bucket would let one client block every customer of
 * a shop. Generous because Georgian mobile carriers put many customers behind
 * one CGNAT address.
 */
export function availabilityRules(p: { ipKey: string }): RateLimitRule[] {
  return [
    { key: `availability:1m:${p.ipKey}`, windowSec: MINUTE, max: 120 },
    { key: `availability:1h:${p.ipKey}`, windowSec: HOUR, max: 2000 },
  ];
}

/** The platform-wide SMS caps; hitting one should alert a human. */
export function isGlobalSmsRule(rule: RateLimitRule): boolean {
  return rule.key.startsWith(SMS_GLOBAL_PREFIX);
}
