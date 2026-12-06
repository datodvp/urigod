import { describe, expect, it } from "vitest";
import {
  bookingCreateRules,
  isGlobalSmsRule,
  otpSendRules,
  otpVerifyRules,
  adminSignInRules,
  ownerSignInRules,
  setPasswordRules,
  reminderSmsRules,
  type RateLimitRule,
} from "./rate-limit-rules";

const SHOP = "11111111-1111-4111-8111-111111111111";
const PHONE = "+995555123456";

const summary = (rules: RateLimitRule[]) => rules.map((r) => `${r.key} ${r.max}/${r.windowSec}s`);

describe("otpSendRules", () => {
  it("checks the cheap shared buckets before the victim's phone quota", () => {
    expect(summary(otpSendRules({ shopId: SHOP, ipKey: "ip:203.0.113.7", phone: PHONE }))).toEqual([
      "sms:global:1h 300/3600s",
      "sms:global:1d 2000/86400s",
      `sms:shop:${SHOP} 60/3600s`,
      "otp:send:1h:ip:203.0.113.7 20/3600s",
      `otp:send:60s:phone:${PHONE} 1/60s`,
      `otp:send:1h:phone:${PHONE} 5/3600s`,
      `otp:send:1d:phone:${PHONE} 10/86400s`,
    ]);
  });

  it("applies the IP rule to the shared unknown bucket too", () => {
    const rules = otpSendRules({ shopId: SHOP, ipKey: "ip:unknown", phone: PHONE });
    expect(rules.find((r) => r.key.includes("ip:"))).toEqual({
      key: "otp:send:1h:ip:unknown",
      windowSec: 3600,
      max: 20,
    });
  });

  it("uses distinct keys per window (rate_limits is keyed by key + window start)", () => {
    const keys = otpSendRules({ shopId: SHOP, ipKey: "ip:unknown", phone: PHONE }).map(
      (r) => r.key,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("otpVerifyRules", () => {
  it("limits per IP bucket, then per phone regardless of IP", () => {
    expect(summary(otpVerifyRules({ ipKey: "ip:2001:db8:1:2::/64", phone: PHONE }))).toEqual([
      "otp:verify:1h:ip:2001:db8:1:2::/64 30/3600s",
      `otp:verify:1d:phone:${PHONE} 15/86400s`,
    ]);
    expect(otpVerifyRules({ ipKey: "ip:unknown", phone: PHONE })[0].key).toBe(
      "otp:verify:1h:ip:unknown",
    );
  });
});

describe("bookingCreateRules", () => {
  it("allows 10 booking attempts per customer per hour", () => {
    expect(bookingCreateRules("c-1")).toEqual([
      { key: "booking:create:customer:c-1", windowSec: 3600, max: 10 },
    ]);
  });
});

describe("isGlobalSmsRule", () => {
  it("flags only the platform-wide SMS caps", () => {
    const [hour, day, shop, ip, phone] = otpSendRules({
      shopId: SHOP,
      ipKey: "ip:unknown",
      phone: PHONE,
    });
    expect(isGlobalSmsRule(hour)).toBe(true);
    expect(isGlobalSmsRule(day)).toBe(true);
    expect(isGlobalSmsRule(shop)).toBe(false);
    expect(isGlobalSmsRule(ip)).toBe(false);
    expect(isGlobalSmsRule(phone)).toBe(false);
  });
});

describe("ownerSignInRules", () => {
  it("checks the IP bucket (10 / 15 min) before the email (10 / hour)", () => {
    expect(ownerSignInRules({ ipKey: "ip:203.0.113.7", email: "owner@demo.test" })).toEqual([
      { key: "login:15m:ip:203.0.113.7", windowSec: 900, max: 10 },
      { key: "login:1h:email:owner@demo.test", windowSec: 3600, max: 10 },
    ]);
  });

  it("buckets emails case-insensitively", () => {
    const [, a] = ownerSignInRules({ ipKey: "ip:unknown", email: "Owner@Demo.TEST" });
    expect(a.key).toBe("login:1h:email:owner@demo.test");
  });
});

describe("adminSignInRules", () => {
  it("uses separate, stricter buckets than the owner sign-in: IP 10 / 15 min, email 5 / hour", () => {
    expect(adminSignInRules({ ipKey: "ip:203.0.113.7", email: "Admin@Urigod.TEST " })).toEqual([
      { key: "admin-login:15m:ip:203.0.113.7", windowSec: 900, max: 10 },
      { key: "admin-login:1h:email:admin@urigod.test", windowSec: 3600, max: 5 },
    ]);
  });
});

describe("setPasswordRules", () => {
  it("allows 10 password changes per user per hour", () => {
    expect(setPasswordRules("u1")).toEqual([
      { key: "password:set:1h:user:u1", windowSec: 3600, max: 10 },
    ]);
  });
});

describe("reminderSmsRules", () => {
  it("checks the platform reminder cap before the per-shop cap", () => {
    expect(summary(reminderSmsRules(SHOP))).toEqual([
      "sms:reminder:global:1d 5000/86400s",
      `sms:reminder:shop:${SHOP}:1d 500/86400s`,
    ]);
  });

  it("uses buckets separate from the OTP caps", () => {
    for (const rule of reminderSmsRules(SHOP)) expect(isGlobalSmsRule(rule)).toBe(false);
  });
});
