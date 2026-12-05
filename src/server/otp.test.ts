import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  /** Keys that rate_limit_hit reports as over the limit. */
  blocked: new Set<string>(),
  charged: [] as string[],
  inserted: [] as unknown[],
  verifyStatus: "ok" as string,
  verifyCalls: 0,
}));
const sms = vi.hoisted(() => ({
  send: vi.fn<(to: string, text: string) => Promise<void>>(async () => {}),
}));

vi.mock("./db/admin", () => ({
  adminDb: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "rate_limit_hit") {
        db.charged.push(args.p_key as string);
        return { data: !db.blocked.has(args.p_key as string), error: null };
      }
      if (fn === "otp_verify") {
        db.verifyCalls++;
        return { data: db.verifyStatus, error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
    from: () => ({
      insert: async (row: unknown) => {
        db.inserted.push(row);
        return { error: null };
      },
    }),
  }),
}));
vi.mock("./env", () => ({ serverEnv: () => ({ OTP_SECRET: "x".repeat(32) }) }));
vi.mock("./sms", () => ({ getSmsProvider: () => sms }));

const { requestOtp, verifyOtp } = await import("./otp");

const SHOP = "11111111-1111-4111-8111-111111111111";
const PHONE = "+995555123456";
const base = { phone: "555 12 34 56", shopId: SHOP, shopName: "Demo" };

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  db.blocked.clear();
  db.charged = [];
  db.inserted = [];
  db.verifyStatus = "ok";
  db.verifyCalls = 0;
  sms.send.mockReset();
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function loggedText(): string {
  return JSON.stringify(errorLog.mock.calls);
}

describe("requestOtp", () => {
  it("charges global, shop, IP and phone buckets in that order, then sends", async () => {
    const result = await requestOtp({ ...base, ip: "203.0.113.7" });
    expect(result).toEqual({ ok: true, phone: PHONE, resendAfterSec: 60 });
    expect(db.charged).toEqual([
      "sms:global:1h",
      "sms:global:1d",
      `sms:shop:${SHOP}`,
      "otp:send:1h:ip:203.0.113.7",
      `otp:send:60s:phone:${PHONE}`,
      `otp:send:1h:phone:${PHONE}`,
      `otp:send:1d:phone:${PHONE}`,
    ]);
    expect(sms.send).toHaveBeenCalledOnce();
    expect(sms.send.mock.calls[0][0]).toBe(PHONE);
  });

  it("puts a missing IP in the shared unknown bucket instead of skipping it", async () => {
    db.blocked.add("otp:send:1h:ip:unknown");
    expect(await requestOtp({ ...base, ip: null })).toEqual({ ok: false, error: "rate_limited" });
    expect(db.charged).toContain("otp:send:1h:ip:unknown");
    expect(sms.send).not.toHaveBeenCalled();
  });

  it("buckets IPv6 clients by /64", async () => {
    await requestOtp({ ...base, ip: "2001:db8:1:2::abcd" });
    expect(db.charged).toContain("otp:send:1h:ip:2001:db8:1:2::/64");
  });

  it("does not burn the victim's phone quota when the IP is blocked", async () => {
    db.blocked.add("otp:send:1h:ip:203.0.113.7");
    expect(await requestOtp({ ...base, ip: "203.0.113.7" })).toEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(db.charged.some((k) => k.includes("phone"))).toBe(false);
    expect(db.inserted).toEqual([]);
  });

  it("alerts loudly when the global cap is hit and sends nothing", async () => {
    db.blocked.add("sms:global:1d");
    expect(await requestOtp({ ...base, ip: "203.0.113.7" })).toEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(loggedText()).toContain("SMS global cap reached");
    expect(db.charged).toEqual(["sms:global:1h", "sms:global:1d"]);
    expect(sms.send).not.toHaveBeenCalled();
  });

  it("does not alert for an ordinary per-phone limit", async () => {
    db.blocked.add(`otp:send:60s:phone:${PHONE}`);
    expect((await requestOtp({ ...base, ip: "203.0.113.7" })).ok).toBe(false);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it("logs a masked number (and never the code) when the SMS fails", async () => {
    sms.send.mockImplementationOnce(async (to, text) => {
      throw new Error(`provider rejected ${to}: ${text}`);
    });
    expect(await requestOtp({ ...base, ip: "203.0.113.7" })).toEqual({
      ok: false,
      error: "sms_failed",
    });
    const text = loggedText();
    expect(text).toContain("+995 555 •• •• 56");
    expect(text).not.toContain("555123456");
    const code = /(\d{4})$/.exec(sms.send.mock.calls[0][1])![1];
    expect(text).not.toContain(code);
  });

  it("rejects numbers that are not Georgian mobiles before any rate limit", async () => {
    expect(await requestOtp({ ...base, phone: "123", ip: null })).toEqual({
      ok: false,
      error: "invalid_phone",
    });
    expect(db.charged).toEqual([]);
  });
});

describe("verifyOtp", () => {
  it("charges the IP bucket then the phone's daily bucket", async () => {
    expect(await verifyOtp({ phone: PHONE, code: "1234", ip: null })).toEqual({
      ok: true,
      phone: PHONE,
    });
    expect(db.charged).toEqual(["otp:verify:1h:ip:unknown", `otp:verify:1d:phone:${PHONE}`]);
  });

  it("stops after 15 checks per phone per day regardless of IP", async () => {
    db.blocked.add(`otp:verify:1d:phone:${PHONE}`);
    expect(await verifyOtp({ phone: PHONE, code: "1234", ip: "198.51.100.9" })).toEqual({
      ok: false,
      error: "rate_limited",
    });
    expect(db.verifyCalls).toBe(0);
  });

  it("maps not_found to invalid_code", async () => {
    db.verifyStatus = "not_found";
    expect(await verifyOtp({ phone: PHONE, code: "1234", ip: null })).toEqual({
      ok: false,
      error: "invalid_code",
    });
  });
});
