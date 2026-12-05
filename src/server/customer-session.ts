import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import type { CurrentCustomer } from "@/lib/booking-contract";
import { adminDb } from "./db/admin";
import { isSessionToken, newSessionToken, sha256Hex } from "./tokens";

/**
 * "Remember this device" after a successful OTP. The cookie holds a random
 * token; the DB stores only its sha256. A session belongs to the shop it was
 * opened on (customer_sessions.shop_id) and only resolves on that shop, even
 * if the cookie is replayed on another host. Customers are global, keyed by
 * phone.
 */
export const DEVICE_COOKIE = "urigod_device";
export const SESSION_DAYS = 180;
const DAY_MS = 24 * 60 * 60_000;
const SESSION_MS = SESSION_DAYS * DAY_MS;

export interface CustomerRecord {
  id: string;
  name: string | null;
  /** E.164. */
  phone: string;
}

/** Trimmed name, or null when blank. Callers validate the length (≤ 100). */
export function cleanName(name: string | null | undefined): string | null {
  const trimmed = name?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Upserts the customer by phone (the name is only overwritten when a
 * non-empty one is given) and opens a 180-day device session. Returns the
 * raw token for the cookie. No cookie handling, so it is usable outside a
 * request.
 */
export async function createCustomerSession(
  phone: string,
  name: string | null,
  shopId: string,
  now: Date = new Date(),
): Promise<{ customer: CustomerRecord; token: string; expiresAt: Date }> {
  const db = adminDb();
  const cleaned = cleanName(name);
  const { data: customer, error } = await db
    .from("customers")
    .upsert(cleaned ? { phone, name: cleaned } : { phone }, { onConflict: "phone" })
    .select("id, name, phone")
    .single<CustomerRecord>();
  if (error) throw error;

  const token = newSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  const { error: sessionError } = await db.from("customer_sessions").insert({
    customer_id: customer.id,
    shop_id: shopId,
    token_hash: sha256Hex(token),
    expires_at: expiresAt.toISOString(),
    last_used_at: now.toISOString(),
  });
  if (sessionError) throw sessionError;

  return { customer, token, expiresAt };
}

/**
 * After a successful OTP (Server Action only: sets the device cookie).
 * `shopId` must be the shop resolved from the request host.
 */
export async function signInCustomer(
  phone: string,
  name: string | null,
  shopId: string,
  now: Date = new Date(),
): Promise<CurrentCustomer> {
  const { customer, token } = await createCustomerSession(phone, name, shopId, now);
  (await cookies()).set(DEVICE_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });
  return { name: customer.name, phone: customer.phone };
}

interface SessionRow {
  id: string;
  last_used_at: string;
  customers: CustomerRecord | null;
}

/**
 * The customer behind a raw device token on this shop, or null if unknown,
 * expired or opened on another shop.
 */
export async function findCustomerByToken(
  token: string,
  shopId: string,
  now: Date = new Date(),
): Promise<CustomerRecord | null> {
  if (!isSessionToken(token)) return null;
  const db = adminDb();
  const { data, error } = await db
    .from("customer_sessions")
    .select("id, last_used_at, customers(id, name, phone)")
    .eq("token_hash", sha256Hex(token))
    .eq("shop_id", shopId)
    .gt("expires_at", now.toISOString())
    .maybeSingle<SessionRow>();
  if (error) throw error;
  if (!data?.customers) return null;

  if (now.getTime() - new Date(data.last_used_at).getTime() >= DAY_MS) {
    const { error: touchError } = await db
      .from("customer_sessions")
      .update({ last_used_at: now.toISOString() })
      .eq("id", data.id);
    if (touchError) console.error("customer session touch failed", touchError.message);
  }
  return data.customers;
}

/**
 * The verified customer on this device for this shop (with id), deduplicated
 * per request. `shopId` must be the shop resolved from the request host.
 */
export const getCurrentCustomerRecord = cache(
  async (shopId: string): Promise<CustomerRecord | null> => {
    const token = (await cookies()).get(DEVICE_COOKIE)?.value;
    return token ? findCustomerByToken(token, shopId) : null;
  },
);

export async function getCurrentCustomer(shopId: string): Promise<CurrentCustomer | null> {
  const customer = await getCurrentCustomerRecord(shopId);
  return customer ? { name: customer.name, phone: customer.phone } : null;
}

export async function updateCustomerName(customerId: string, name: string): Promise<void> {
  const { error } = await adminDb().from("customers").update({ name }).eq("id", customerId);
  if (error) throw error;
}
