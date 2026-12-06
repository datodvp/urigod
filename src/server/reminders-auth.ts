import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** The local-development secret (supabase/seed.sql Vault value). Never valid in production. */
export const LOCAL_CRON_SECRET = "local-dev-reminder-secret-0123456789abcdef";
export const CRON_SECRET_MIN_LENGTH = 32;

export type CronSecretProblem = "unset" | "too_short" | "local_value_in_production";

/**
 * Why CRON_SECRET can't be used, or null. Checked by the route (→ 503
 * not_configured + ALERT), not by the env schema, so a typo in this variable
 * only disables reminders instead of taking the whole site down.
 */
export function cronSecretProblem(
  secret: string | undefined,
  nodeEnv: string | undefined,
): CronSecretProblem | null {
  if (!secret) return "unset";
  if (secret.length < CRON_SECRET_MIN_LENGTH) return "too_short";
  if (nodeEnv === "production" && secret === LOCAL_CRON_SECRET) return "local_value_in_production";
  return null;
}

/**
 * Checks `Authorization: Bearer {CRON_SECRET}` for POST /api/cron/reminders
 * in constant time: both sides are hashed to 32 bytes first, so neither the
 * content nor the length of the secret leaks through timing.
 */
export function isAuthorizedCronRequest(header: string | null, secret: string): boolean {
  if (!secret) return false;
  return timingSafeEqual(sha256(header ?? ""), sha256(`Bearer ${secret}`));
}
