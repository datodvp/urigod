import { describe, expect, it } from "vitest";
import { cronSecretProblem, isAuthorizedCronRequest, LOCAL_CRON_SECRET } from "./reminders-auth";

const SECRET = "local-dev-reminder-secret-0123456789abcdef";

describe("isAuthorizedCronRequest", () => {
  it("accepts exactly 'Bearer {secret}'", () => {
    expect(isAuthorizedCronRequest(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it("rejects a missing, wrong, prefixed, suffixed or differently-cased header", () => {
    for (const header of [
      null,
      "",
      SECRET,
      "Bearer ",
      `Bearer ${SECRET}x`,
      `Bearer ${SECRET.slice(0, -1)}`,
      `bearer ${SECRET}`,
      `Basic ${SECRET}`,
      `Bearer  ${SECRET}`,
      `Bearer ${SECRET.toUpperCase()}`,
    ]) {
      expect(isAuthorizedCronRequest(header, SECRET), String(header)).toBe(false);
    }
  });

  it("never accepts anything when the secret is empty", () => {
    expect(isAuthorizedCronRequest("Bearer ", "")).toBe(false);
    expect(isAuthorizedCronRequest("Bearer", "")).toBe(false);
  });
});

describe("cronSecretProblem", () => {
  it("accepts a 32+ char secret", () => {
    expect(cronSecretProblem("x".repeat(32), "production")).toBeNull();
    expect(cronSecretProblem(SECRET, "development")).toBeNull();
  });

  it("reports unset and too-short secrets", () => {
    expect(cronSecretProblem(undefined, "development")).toBe("unset");
    expect(cronSecretProblem("", "production")).toBe("unset");
    expect(cronSecretProblem("x".repeat(31), "development")).toBe("too_short");
  });

  it("refuses the known local secret in production only", () => {
    expect(LOCAL_CRON_SECRET).toBe(SECRET);
    expect(cronSecretProblem(LOCAL_CRON_SECRET, "production")).toBe("local_value_in_production");
    expect(cronSecretProblem(LOCAL_CRON_SECRET, "test")).toBeNull();
  });
});
