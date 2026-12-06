import { describe, expect, it } from "vitest";
import { businessError, isExclusionViolation, isForeignKeyViolation } from "./db-errors";

describe("db error helpers", () => {
  it("reads the message of P0001 errors only when it is an expected code", () => {
    const err = { code: "P0001", message: "overlapping_ranges" };
    expect(businessError(err, ["not_found", "overlapping_ranges"] as const)).toBe(
      "overlapping_ranges",
    );
    expect(businessError(err, ["not_found"] as const)).toBeNull();
    expect(
      businessError({ code: "23505", message: "not_found" }, ["not_found"] as const),
    ).toBeNull();
    expect(businessError(null, ["not_found"] as const)).toBeNull();
  });

  it("recognises exclusion and foreign-key violations", () => {
    expect(isExclusionViolation({ code: "23P01" })).toBe(true);
    expect(isExclusionViolation({ code: "P0001" })).toBe(false);
    expect(isForeignKeyViolation({ code: "23503" })).toBe(true);
    expect(isForeignKeyViolation(undefined)).toBe(false);
  });
});
