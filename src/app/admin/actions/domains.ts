"use server";

import type {
  ActionResult,
  DomainError,
  DomainInfo,
  SetCustomDomainInput,
} from "@/lib/admin-contract";
import { adminAction } from "@/server/admin/action";
import { refreshDomain, removeCustomDomain, setCustomDomain } from "@/server/admin/domains";
import { setCustomDomainInput, shopIdInput } from "@/server/admin/schemas";

/*
 * Super admin custom domain Server Actions. Contract: src/lib/admin-contract.ts.
 * Provider: src/server/domains (Vercel in production, simulation in development).
 */

export async function setCustomDomainAction(
  input: SetCustomDomainInput,
): Promise<ActionResult<DomainInfo, DomainError>> {
  return adminAction("setCustomDomain", setCustomDomainInput, input, (_admin, i) =>
    setCustomDomain(i),
  );
}

export async function refreshDomainAction(input: {
  shopId: string;
}): Promise<ActionResult<DomainInfo, DomainError>> {
  return adminAction("refreshDomain", shopIdInput, input, (_admin, i) => refreshDomain(i));
}

export async function removeCustomDomainAction(input: {
  shopId: string;
}): Promise<ActionResult<void, DomainError>> {
  return adminAction("removeCustomDomain", shopIdInput, input, (_admin, i) =>
    removeCustomDomain(i),
  );
}
