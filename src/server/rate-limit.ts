import "server-only";
import { adminDb } from "./db/admin";
import type { RateLimitRule } from "./rate-limit-rules";

export type { RateLimitRule } from "./rate-limit-rules";

/** Counts one hit against a rule; true while the rule is within its limit. */
export type RateLimitHit = (rule: RateLimitRule) => Promise<boolean>;

const dbHit: RateLimitHit = async (rule) => {
  const { data, error } = await adminDb().rpc("rate_limit_hit", {
    p_key: rule.key,
    p_window_seconds: rule.windowSec,
    p_max: rule.max,
  });
  if (error) throw error;
  return data === true;
};

/**
 * Counts one hit against each rule in order (public.rate_limit_hit, fixed
 * windows) and stops at the first that is over its limit, so later rules are
 * not charged. Returns that rule, or null when all rules allow the call.
 */
export async function firstBlockedRule(
  rules: RateLimitRule[],
  hit: RateLimitHit = dbHit,
): Promise<RateLimitRule | null> {
  for (const rule of rules) {
    if (!(await hit(rule))) return rule;
  }
  return null;
}

export async function rateLimitAllows(
  rules: RateLimitRule[],
  hit: RateLimitHit = dbHit,
): Promise<boolean> {
  return (await firstBlockedRule(rules, hit)) === null;
}
