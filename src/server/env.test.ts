import { describe, expect, it } from "vitest";
import { serverEnvSchema } from "./env";

const base = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk",
  SUPABASE_SECRET_KEY: "sk",
  OTP_SECRET: "s".repeat(32),
};

describe("serverEnvSchema", () => {
  it("allows the console SMS provider (or none) outside production", () => {
    for (const NODE_ENV of ["development", "test", undefined]) {
      expect(serverEnvSchema.safeParse({ ...base, NODE_ENV }).success).toBe(true);
      expect(
        serverEnvSchema.safeParse({ ...base, NODE_ENV, SMS_PROVIDER: "console" }).success,
      ).toBe(true);
    }
  });

  it("does not take the whole site down in production without an SMS provider", () => {
    // Sending codes is refused by createSmsProvider instead (see sms/index.test.ts).
    expect(serverEnvSchema.safeParse({ ...base, NODE_ENV: "production" }).success).toBe(true);
  });

  it("rejects unknown provider names", () => {
    expect(serverEnvSchema.safeParse({ ...base, SMS_PROVIDER: "twilio-ish" }).success).toBe(false);
  });

  it("still requires a long OTP secret", () => {
    expect(serverEnvSchema.safeParse({ ...base, OTP_SECRET: "short" }).success).toBe(false);
  });

  it("never fails on CRON_SECRET (a typo must not take the site down; the route checks it)", () => {
    expect(serverEnvSchema.parse(base).CRON_SECRET).toBeUndefined();
    expect(serverEnvSchema.parse({ ...base, CRON_SECRET: "" }).CRON_SECRET).toBeUndefined();
    expect(serverEnvSchema.parse({ ...base, CRON_SECRET: "short" }).CRON_SECRET).toBe("short");
    expect(serverEnvSchema.parse({ ...base, CRON_SECRET: "c".repeat(40) }).CRON_SECRET).toBe(
      "c".repeat(40),
    );
  });

  it("defaults APP_PORT to 3000 and falls back to 3000 on garbage instead of failing", () => {
    expect(serverEnvSchema.parse(base).APP_PORT).toBe(3000);
    expect(serverEnvSchema.parse({ ...base, APP_PORT: "3001" }).APP_PORT).toBe(3001);
    for (const APP_PORT of ["", "0", "65536", "abc", "30.5"]) {
      expect(serverEnvSchema.parse({ ...base, APP_PORT }).APP_PORT, APP_PORT).toBe(3000);
    }
  });

  it("never fails on the optional Vercel domain variables (the domain actions check them)", () => {
    const env = serverEnvSchema.parse({ ...base, NODE_ENV: "production" });
    expect([env.VERCEL_TOKEN, env.VERCEL_PROJECT_ID, env.VERCEL_TEAM_ID]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    const blank = serverEnvSchema.parse({
      ...base,
      VERCEL_TOKEN: "",
      VERCEL_PROJECT_ID: "",
      VERCEL_TEAM_ID: "",
    });
    expect([blank.VERCEL_TOKEN, blank.VERCEL_PROJECT_ID, blank.VERCEL_TEAM_ID]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(serverEnvSchema.parse({ ...base, VERCEL_TOKEN: " t " }).VERCEL_TOKEN).toBe("t");
  });

  it("parses PLATFORM_DOMAINS as a comma list and never fails on it", () => {
    expect(serverEnvSchema.parse(base).PLATFORM_DOMAINS).toEqual([]);
    expect(serverEnvSchema.parse({ ...base, PLATFORM_DOMAINS: "" }).PLATFORM_DOMAINS).toEqual([]);
    expect(
      serverEnvSchema.parse({ ...base, PLATFORM_DOMAINS: " Urigod.com, ,urigod.net. ,bad value" })
        .PLATFORM_DOMAINS,
    ).toEqual(["urigod.com", "urigod.net", "bad value"]);
  });
});
