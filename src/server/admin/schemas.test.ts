import { describe, expect, it } from "vitest";
import {
  createShopInput,
  inviteOwnerInput,
  ownerRefInput,
  setCustomDomainInput,
  setShopStatusInput,
  shopIdInput,
} from "./schemas";

const SHOP = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";

describe("createShopInput", () => {
  it("trims the name, lowercases the slug, normalizes an optional owner email", () => {
    expect(
      createShopInput.parse({ name: "  Mad Men ", slug: " MadMen ", ownerEmail: " A@B.GE " }),
    ).toEqual({ name: "Mad Men", slug: "madmen", ownerEmail: "a@b.ge" });
    expect(createShopInput.parse({ name: "X", slug: "x", ownerEmail: "  " })).toEqual({
      name: "X",
      slug: "x",
    });
    expect(createShopInput.parse({ name: "X", slug: "x" })).toEqual({ name: "X", slug: "x" });
  });

  it("rejects bad names and emails; slug format is checked by the action", () => {
    expect(createShopInput.safeParse({ name: " ", slug: "x" }).success).toBe(false);
    expect(createShopInput.safeParse({ name: "x".repeat(101), slug: "x" }).success).toBe(false);
    expect(createShopInput.safeParse({ name: "X", slug: "x", ownerEmail: "nope" }).success).toBe(
      false,
    );
    expect(createShopInput.safeParse({ name: "X", slug: "x".repeat(200) }).success).toBe(false);
  });
});

describe("id and small inputs", () => {
  it("validate uuids and enums", () => {
    expect(setShopStatusInput.safeParse({ shopId: SHOP, status: "inactive" }).success).toBe(true);
    expect(setShopStatusInput.safeParse({ shopId: SHOP, status: "deleted" }).success).toBe(false);
    expect(shopIdInput.safeParse({ shopId: "x" }).success).toBe(false);
    expect(ownerRefInput.safeParse({ shopId: SHOP, userId: USER }).success).toBe(true);
    expect(ownerRefInput.safeParse({ shopId: SHOP, userId: "1" }).success).toBe(false);
    expect(inviteOwnerInput.parse({ shopId: SHOP, email: " O@X.ge" }).email).toBe("o@x.ge");
    expect(inviteOwnerInput.safeParse({ shopId: SHOP, email: "o@" }).success).toBe(false);
    expect(setCustomDomainInput.safeParse({ shopId: SHOP, domain: "madmen.ge" }).success).toBe(
      true,
    );
    expect(setCustomDomainInput.safeParse({ shopId: SHOP, domain: "a".repeat(400) }).success).toBe(
      false,
    );
  });
});
