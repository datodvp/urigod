import "server-only";
import { z } from "zod";

/** SMS providers that are allowed in production (real senders only). */
export const PRODUCTION_SMS_PROVIDERS: readonly string[] = [];

export const NO_REAL_SMS_PROVIDER =
  'no real SMS provider configured: set SMS_PROVIDER to a real provider in production ("console" only prints codes and is development-only)';

// The production SMS rule is enforced in createSmsProvider (src/server/sms),
// not here: an env check would take the whole site down in production, while
// only sending codes needs a real provider.
export const serverEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),
  ROOT_DOMAIN: z.string().min(1).default("localhost"),
  /** HMAC key for OTP code hashes. */
  OTP_SECRET: z.string().min(32),
  /** Unset means "console" in development. Production needs a real provider. */
  SMS_PROVIDER: z.enum(["console"]).optional(),
  NODE_ENV: z.string().optional(),
});

let cached: z.infer<typeof serverEnvSchema> | undefined;

/** Server environment, validated on first use (fails loudly if misconfigured). */
export function serverEnv() {
  cached ??= serverEnvSchema.parse(process.env);
  return cached;
}
