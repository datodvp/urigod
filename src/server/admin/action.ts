import "server-only";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { CommonError } from "@/lib/dashboard-contract";
import { fail } from "../dashboard/action";
import { logActionError } from "../dashboard/db-errors";
import {
  getPlatformAdmin,
  getSignedInAdmin,
  type PlatformAdmin,
  type SignedInAdmin,
} from "./admin";

type Failure<E extends string = CommonError> = { ok: false; error: E };

export { fail };

/**
 * Runs one super admin mutation with the rules shared by every admin action
 * (mirrors ownerAction):
 *   1. the caller must be a signed-in platform admin on the admin host
 *      (else "unauthorized");
 *   2. the input must pass `schema` (else "invalid_input");
 *   3. unexpected errors are logged as "[admin <name>] failed" (message + code
 *      only; never invite links, which are only ever in return values) and
 *      returned as "unknown";
 *   4. on success the admin tree is revalidated.
 */
export async function adminAction<S extends z.ZodType, R extends { ok: boolean }>(
  name: string,
  schema: S,
  rawInput: unknown,
  run: (admin: PlatformAdmin, input: z.output<S>) => Promise<R>,
): Promise<R | Failure> {
  let result: R | Failure;
  try {
    const admin = await getPlatformAdmin();
    if (!admin) return fail("unauthorized");
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) return fail("invalid_input");
    result = await run(admin, parsed.data);
  } catch (e) {
    logActionError(name, e, "admin");
    return fail("unknown");
  }
  if (result.ok) revalidatePath("/admin", "layout");
  return result;
}

/**
 * Like adminAction, but for the MFA step itself (/mfa): the caller must be a
 * signed-in platform admin on the admin host with a verified session of ANY
 * assurance level (aal1 right after the password, or aal2), because the
 * whole point is to reach aal2. Zod, logging and "unknown" as in adminAction;
 * no revalidation (the UI navigates after success).
 * Use ONLY for src/app/admin/actions/mfa.ts.
 */
export async function adminMfaAction<S extends z.ZodType, R extends { ok: boolean }>(
  name: string,
  schema: S,
  rawInput: unknown,
  run: (admin: SignedInAdmin, input: z.output<S>) => Promise<R>,
): Promise<R | Failure> {
  try {
    const admin = await getSignedInAdmin();
    if (!admin) return fail("unauthorized");
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) return fail("invalid_input");
    return await run(admin, parsed.data);
  } catch (e) {
    logActionError(name, e, "admin");
    return fail("unknown");
  }
}
