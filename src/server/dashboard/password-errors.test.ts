import { describe, expect, it } from "vitest";
import { changePasswordErrorFor } from "./password-errors";

describe("changePasswordErrorFor", () => {
  it("maps GoTrue's current-password errors to wrong_password", () => {
    expect(changePasswordErrorFor({ code: "current_password_invalid", status: 400 })).toBe(
      "wrong_password",
    );
    expect(changePasswordErrorFor({ code: "current_password_required", status: 400 })).toBe(
      "wrong_password",
    );
  });

  it("maps weak / same password and rate limits", () => {
    expect(changePasswordErrorFor({ code: "weak_password", status: 422 })).toBe("weak_password");
    expect(changePasswordErrorFor({ code: "same_password", status: 422 })).toBe("same_password");
    expect(changePasswordErrorFor({ code: "over_request_rate_limit", status: 429 })).toBe(
      "rate_limited",
    );
    expect(changePasswordErrorFor({ status: 429 })).toBe("rate_limited");
  });

  it("returns null for anything unexpected (caller throws → unknown + log)", () => {
    expect(changePasswordErrorFor({ code: "reauthentication_needed", status: 400 })).toBeNull();
    expect(changePasswordErrorFor({ code: "unexpected_failure", status: 500 })).toBeNull();
    expect(changePasswordErrorFor({})).toBeNull();
  });
});
