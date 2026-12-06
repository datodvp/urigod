import "server-only";
import { headers } from "next/headers";
import type { ActionResult, SignInError } from "@/lib/dashboard-contract";
import { clientIpFrom, ipRateLimitKey } from "../client-ip";
import { userDb } from "../db/server";
import { firstBlockedRule } from "../rate-limit";
import { ownerSignInRules } from "../rate-limit-rules";
import { fail } from "./action";
import { logActionError } from "./db-errors";
import { signInInput } from "./schemas";

/**
 * Shop owner password sign-in.
 *
 * 1. Zod (malformed → "invalid_input").
 * 2. Rate limit: IP bucket 10 / 15 min, then email 10 / hour (every attempt
 *    counts) → "rate_limited".
 * 3. supabase.auth.signInWithPassword with the cookie-writing userDb() client,
 *    so the session cookies are set on this Server Action's response.
 * 4. The account must own a shop (shop_members role 'owner', read through
 *    RLS); otherwise it is signed out again → "no_shop".
 * Wrong email and wrong password both return "invalid_credentials" (no
 * account enumeration).
 */
export async function signIn(raw: unknown): Promise<ActionResult<void, SignInError>> {
  const parsed = signInInput.safeParse(raw);
  if (!parsed.success) return fail("invalid_input");
  const { email, password } = parsed.data;

  try {
    const ipKey = ipRateLimitKey(clientIpFrom(await headers()));
    if (await firstBlockedRule(ownerSignInRules({ ipKey, email }))) return fail("rate_limited");

    const db = await userDb();
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      if (error?.status === 429) return fail("rate_limited");
      if (!error || error.code === "invalid_credentials" || error.status === 400) {
        return fail("invalid_credentials");
      }
      throw error;
    }

    const { data: member, error: memberError } = await db
      .from("shop_members")
      .select("shop_id")
      .eq("user_id", data.user.id)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle<{ shop_id: string }>();
    if (memberError) {
      await db.auth.signOut({ scope: "local" });
      throw memberError;
    }
    if (!member) {
      await db.auth.signOut({ scope: "local" });
      return fail("no_shop");
    }
    return { ok: true };
  } catch (e) {
    logActionError("signIn", e);
    return fail("unknown");
  }
}

/** Ends this device's session (other devices stay signed in). Never throws. */
export async function signOut(): Promise<void> {
  try {
    const db = await userDb();
    await db.auth.signOut({ scope: "local" });
  } catch (e) {
    logActionError("signOut", e);
  }
}
