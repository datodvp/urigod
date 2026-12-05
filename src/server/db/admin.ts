import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "../env";

let client: SupabaseClient | undefined;

/**
 * Service-role client: bypasses RLS. Server only. Every query made with it
 * MUST be scoped to a shop id that the server resolved itself (from the
 * request host or the signed-in owner's membership), never one taken from
 * user input without checking.
 */
export function adminDb(): SupabaseClient {
  if (!client) {
    const env = serverEnv();
    client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
