import { describe, expect, it } from "vitest";
import { inviteDecision } from "./invite-decision";

const SHOP = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const user = (over: Partial<Parameters<typeof inviteDecision>[0] & object> = {}) => ({
  user_id: "u1",
  password_set: false,
  is_platform_admin: false,
  shop_ids: [] as string[],
  ...over,
});

describe("inviteDecision", () => {
  it("creates a new user when the email is unknown", () => {
    expect(inviteDecision(null, SHOP)).toEqual({ kind: "new" });
  });

  it("refuses platform admins before anything else (account takeover guard)", () => {
    expect(inviteDecision(user({ is_platform_admin: true, shop_ids: [SHOP] }), SHOP)).toEqual({
      kind: "refuse",
      error: "not_allowed",
    });
  });

  it("refuses owners of this shop and of other shops (one shop per owner)", () => {
    expect(inviteDecision(user({ shop_ids: [SHOP] }), SHOP)).toEqual({
      kind: "refuse",
      error: "already_owner",
    });
    expect(inviteDecision(user({ shop_ids: [OTHER] }), SHOP)).toEqual({
      kind: "refuse",
      error: "owner_of_other_shop",
    });
  });

  it("adds an existing account without a shop; a link only when it has no password", () => {
    expect(inviteDecision(user(), SHOP)).toEqual({
      kind: "existing",
      userId: "u1",
      needsLink: true,
    });
    expect(inviteDecision(user({ password_set: true, shop_ids: null }), SHOP)).toEqual({
      kind: "existing",
      userId: "u1",
      needsLink: false,
    });
  });
});
