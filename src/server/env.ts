import "server-only";
import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),
  ROOT_DOMAIN: z.string().min(1).default("localhost"),
});

let cached: z.infer<typeof schema> | undefined;

/** Server environment, validated on first use (fails loudly if misconfigured). */
export function serverEnv() {
  cached ??= schema.parse(process.env);
  return cached;
}
