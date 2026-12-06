"use server";

import type { ActionResult, SaveServiceInput } from "@/lib/dashboard-contract";
import { saveService } from "@/server/dashboard/catalog-mutations";

/*
 * Service Server Actions. Contract: src/lib/dashboard-contract.ts.
 * Logic: src/server/dashboard/catalog-mutations.ts. No delete: deactivate.
 */

/** Creates the service when `id` is omitted, else updates it. */
export async function saveServiceAction(
  input: SaveServiceInput,
): Promise<ActionResult<{ id: string }>> {
  return saveService(input);
}
