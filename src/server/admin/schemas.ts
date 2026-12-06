import "server-only";
import { z } from "zod";
import { emailSchema } from "./invite-link";

/*
 * Zod schemas for every super admin input. Mirrors src/lib/admin-contract.ts.
 * Slug and domain rules are checked by the actions (src/lib/slug.ts,
 * src/lib/domain.ts) because they map to their own error codes.
 */

const id = z.uuid();

export const createShopInput = z.object({
  name: z.string().trim().min(1).max(100),
  /** Format / reserved names are checked in createShop (→ invalid_input / slug_reserved). */
  slug: z.string().trim().toLowerCase().max(100),
  ownerEmail: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    emailSchema.optional(),
  ),
});

export const shopIdInput = z.object({ shopId: id });

export const setShopStatusInput = z.object({
  shopId: id,
  status: z.enum(["active", "inactive"]),
});

export const inviteOwnerInput = z.object({ shopId: id, email: emailSchema });

export const ownerRefInput = z.object({ shopId: id, userId: id });

export const setCustomDomainInput = z.object({
  shopId: id,
  /** Normalized in the action (→ invalid_domain). */
  domain: z.string().max(300),
});
