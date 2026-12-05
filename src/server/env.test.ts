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
});
