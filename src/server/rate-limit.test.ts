import { describe, expect, it } from "vitest";
import { firstBlockedRule, rateLimitAllows, type RateLimitRule } from "./rate-limit";

const rule = (key: string): RateLimitRule => ({ key, windowSec: 60, max: 1 });

function fakeHit(blocked: string[]) {
  const charged: string[] = [];
  const hit = async (r: RateLimitRule) => {
    charged.push(r.key);
    return !blocked.includes(r.key);
  };
  return { hit, charged };
}

describe("firstBlockedRule", () => {
  it("returns null and charges every rule when all allow", async () => {
    const { hit, charged } = fakeHit([]);
    expect(await firstBlockedRule([rule("a"), rule("b"), rule("c")], hit)).toBeNull();
    expect(charged).toEqual(["a", "b", "c"]);
  });

  it("stops at the first blocked rule and does not charge later ones", async () => {
    const { hit, charged } = fakeHit(["b", "c"]);
    expect(await firstBlockedRule([rule("a"), rule("b"), rule("c")], hit)).toEqual(rule("b"));
    expect(charged).toEqual(["a", "b"]);
  });

  it("allows an empty rule list", async () => {
    expect(await rateLimitAllows([], fakeHit([]).hit)).toBe(true);
  });

  it("rateLimitAllows mirrors firstBlockedRule", async () => {
    expect(await rateLimitAllows([rule("a")], fakeHit(["a"]).hit)).toBe(false);
    expect(await rateLimitAllows([rule("a")], fakeHit([]).hit)).toBe(true);
  });
});
