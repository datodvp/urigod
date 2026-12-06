import "server-only";
import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { CommonError } from "@/lib/dashboard-contract";
import { logActionError } from "./db-errors";
import { getOwner, type Owner } from "./owner";

type Failure<E extends string = CommonError> = { ok: false; error: E };

export const fail = <E extends string>(error: E): Failure<E> => ({ ok: false, error });

/**
 * Runs one owner mutation with the rules shared by every dashboard action:
 *   1. the caller must be a signed-in shop owner (else "unauthorized"; the
 *      shop always comes from the membership, never from the client);
 *   2. the input must pass `schema` (else "invalid_input");
 *   3. unexpected errors are logged (message + code, phones masked) and
 *      returned as "unknown", never passed to the client raw;
 *   4. on success the dashboard tree is revalidated so Server Components
 *      re-render with fresh data.
 */
export async function ownerAction<S extends z.ZodType, R extends { ok: boolean }>(
  name: string,
  schema: S,
  rawInput: unknown,
  run: (owner: Owner, input: z.output<S>) => Promise<R>,
): Promise<R | Failure> {
  let result: R | Failure;
  try {
    const owner = await getOwner();
    if (!owner) return fail("unauthorized");
    const parsed = schema.safeParse(rawInput);
    if (!parsed.success) return fail("invalid_input");
    result = await run(owner, parsed.data);
  } catch (e) {
    logActionError(name, e);
    return fail("unknown");
  }
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
