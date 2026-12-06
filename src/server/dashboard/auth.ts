import "server-only";
import { headers } from "next/headers";
import type { ActionResult, SignInError } from "@/lib/dashboard-contract";
import { clientIpFrom, ipRateLimitKey } from "../client-ip";
import { userDb } from "../db/server";
import { firstBlockedRule } from "../rate-limit";
import { ownerSignInRules, type RateLimitRule } from "../rate-limit-rules";
import { fail } from "./action";
import { logActionError } from "./db-errors";
import { signInInput } from "./schemas";

type UserDb = Awaited<ReturnType<typeof userDb>>;

/**
 * Password sign-in shared by the owner dashboard and the super admin.
 *
 * 1. Zod (malformed → "invalid_input").
 * 2. Rate limit `rules({ ipKey, email })` → "rate_limited".
 * 3. supabase.auth.signInWithPassword with the cookie-writing userDb() client,
 *    so the session cookies are set on this Server Action's response (host-only
 *    cookies: an app. session and an admin. session are separate).
 * 4. `authorize(db, userId)` must return true; otherwise the account is signed
 *    out again → `denied`. If it throws, the account is signed out too.
 * Wrong email and wrong password both return "invalid_credentials" (no
 * account enumeration). GoTrue 429 → "rate_limited".
 */
export async function passwordSignIn<D extends string>(
  raw: unknown,
  opts: {
    name: string;
    scope: string;
    rules: (p: { ipKey: string; email: string }) => RateLimitRule[];
    authorize: (db: UserDb, userId: string) => Promise<boolean>;
    denied: D;
  },
): Promise<ActionResult<void, "invalid_credentials" | "rate_limited" | D>> {
  const parsed = signInInput.safeParse(raw);
  if (!parsed.success) return fail("invalid_input");
  const { email, password } = parsed.data;

  try {
    const ipKey = ipRateLimitKey(clientIpFrom(await headers()));
    if (await firstBlockedRule(opts.rules({ ipKey, email }))) return fail("rate_limited");

    const db = await userDb();
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      if (error?.status === 429) return fail("rate_limited");
      if (!error || error.code === "invalid_credentials" || error.status === 400) {
        return fail("invalid_credentials");
      }
      throw error;
    }

    let allowed: boolean;
    try {
      allowed = await opts.authorize(db, data.user.id);
    } catch (e) {
      await db.auth.signOut({ scope: "local" });
      throw e;
    }
    if (!allowed) {
      await db.auth.signOut({ scope: "local" });
      return fail(opts.denied);
    }
    return { ok: true };
  } catch (e) {
    logActionError(opts.name, e, opts.scope);
    return fail("unknown");
  }
}

/**
 * Shop owner password sign-in: rate limit ownerSignInRules (IP 10 / 15 min,
 * then email 10 / hour); the account must own a shop (shop_members role
 * 'owner', read through RLS), else it is signed out again → "no_shop".
 */
export async function signIn(raw: unknown): Promise<ActionResult<void, SignInError>> {
  return passwordSignIn(raw, {
    name: "signIn",
    scope: "dashboard",
    rules: ownerSignInRules,
    denied: "no_shop",
    authorize: async (db, userId) => {
      const { data: member, error } = await db
        .from("shop_members")
        .select("shop_id")
        .eq("user_id", userId)
        .eq("role", "owner")
        .limit(1)
        .maybeSingle<{ shop_id: string }>();
      if (error) throw error;
      return member !== null;
    },
  });
}

/** Ends this device's session (other devices stay signed in). Never throws. */
export async function signOut(scope = "dashboard"): Promise<void> {
  try {
    const db = await userDb();
    await db.auth.signOut({ scope: "local" });
  } catch (e) {
    logActionError("signOut", e, scope);
  }
}
