"use server";

import { z } from "zod";
import { isLocalDate, isLocalTime } from "@/core/availability";
import {
  ANY_STAFF,
  type AvailabilityQueryInput,
  type AvailabilityResult,
  type CancelBookingInput,
  type CancelResult,
  type CreateBookingActionResult,
  type CreateBookingInput,
  type CurrentCustomer,
  type RequestOtpInput,
  type RequestOtpResult,
  type VerifyOtpInput,
  type VerifyOtpResult,
} from "@/lib/booking-contract";
import { maskPhonesIn } from "@/lib/phone";
import { getAvailability } from "@/server/availability";
import { ipRateLimitKey } from "@/server/client-ip";
import { toActionBookingError } from "@/server/booking-errors";
import { createOnlineBooking } from "@/server/bookings";
import { cancelBooking } from "@/server/cancel";
import {
  cleanName,
  getCurrentCustomer,
  getCurrentCustomerRecord,
  signInCustomer,
  updateCustomerName,
} from "@/server/customer-session";
import { adminDb } from "@/server/db/admin";
import { requestOtp, verifyOtp } from "@/server/otp";
import { firstBlockedRule, rateLimitAllows } from "@/server/rate-limit";
import { availabilityRules, bookingCreateRules } from "@/server/rate-limit-rules";
import { requestContext } from "@/server/request";

/*
 * Customer booking Server Actions. Contract: src/lib/booking-contract.ts.
 * Every action resolves the shop from the Host header; the client never sends
 * a shop id. Unexpected errors are logged and returned as a generic result,
 * never passed to the client raw.
 */

const localDate = z.string().refine(isLocalDate);
const localTime = z.string().refine(isLocalTime);
const name = z.string().trim().max(100).optional();

/** Logs message + code only (no details/hints), with phone numbers masked. */
function logError(action: string, error: unknown) {
  const detail =
    error && typeof error === "object" && "message" in error
      ? {
          message: maskPhonesIn(String((error as { message: unknown }).message)),
          code: (error as { code?: unknown }).code,
        }
      : maskPhonesIn(String(error));
  console.error(`[action ${action}] failed`, detail);
}

// ---------------------------------------------------------------------------

const availabilityInput = z.object({
  serviceId: z.uuid().optional(),
  staffId: z.uuid().optional(),
  date: localDate.optional(),
  time: localTime.optional(),
});

/**
 * Throws (the UI catches and offers a retry): "invalid_input", "rate_limited"
 * (availabilityRules: IP 120 / minute, then 2000 / hour), "unavailable".
 */
export async function getAvailabilityAction(
  query: AvailabilityQueryInput,
): Promise<AvailabilityResult> {
  const parsed = availabilityInput.safeParse(query);
  if (!parsed.success) throw new Error("invalid_input");
  let result: AvailabilityResult | null | "rate_limited";
  try {
    const { shop, ip } = await requestContext();
    if (!shop) {
      result = null;
    } else if (await firstBlockedRule(availabilityRules({ ipKey: ipRateLimitKey(ip) }))) {
      result = "rate_limited";
    } else {
      result = await getAvailability({ shopId: shop.id, ...parsed.data });
    }
  } catch (e) {
    logError("getAvailability", e);
    throw new Error("unavailable");
  }
  if (result === "rate_limited") throw new Error("rate_limited");
  if (!result) throw new Error("unavailable");
  return result;
}

// ---------------------------------------------------------------------------

const requestOtpInput = z.object({ phone: z.string().max(40) });

export async function requestOtpAction(input: RequestOtpInput): Promise<RequestOtpResult> {
  const parsed = requestOtpInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_phone" };
  try {
    const { shop, ip } = await requestContext();
    if (!shop) return { ok: false, error: "unknown" };
    return await requestOtp({
      phone: parsed.data.phone,
      ip,
      shopId: shop.id,
      shopName: shop.name,
    });
  } catch (e) {
    logError("requestOtp", e);
    return { ok: false, error: "unknown" };
  }
}

// ---------------------------------------------------------------------------

const verifyOtpInput = z.object({
  phone: z.string().max(40),
  code: z.string().regex(/^[0-9]{4}$/),
  name,
});

export async function verifyOtpAction(input: VerifyOtpInput): Promise<VerifyOtpResult> {
  const parsed = verifyOtpInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  try {
    const { shop, ip } = await requestContext();
    if (!shop) return { ok: false, error: "unknown" };
    const result = await verifyOtp({ phone: parsed.data.phone, code: parsed.data.code, ip });
    if (!result.ok) return result;
    const customer = await signInCustomer(result.phone, cleanName(parsed.data.name), shop.id);
    return { ok: true, customer };
  } catch (e) {
    logError("verifyOtp", e);
    return { ok: false, error: "unknown" };
  }
}

// ---------------------------------------------------------------------------

export async function getCurrentCustomerAction(): Promise<CurrentCustomer | null> {
  try {
    const { shop } = await requestContext();
    return shop ? await getCurrentCustomer(shop.id) : null;
  } catch (e) {
    logError("getCurrentCustomer", e);
    return null;
  }
}

// ---------------------------------------------------------------------------

const createBookingInput = z.object({
  serviceId: z.uuid(),
  staffId: z.union([z.uuid(), z.literal(ANY_STAFF)]),
  date: localDate,
  time: localTime,
  name,
});

export async function createBookingAction(
  input: CreateBookingInput,
): Promise<CreateBookingActionResult> {
  const parsed = createBookingInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  try {
    const { shop } = await requestContext();
    if (!shop) return { ok: false, error: "shop_unavailable" };

    const customer = await getCurrentCustomerRecord(shop.id);
    if (!customer) return { ok: false, error: "not_verified" };

    const given = cleanName(parsed.data.name);
    const customerName = given ?? customer.name;
    if (!customerName) return { ok: false, error: "invalid_input" };

    if (!(await rateLimitAllows(bookingCreateRules(customer.id)))) {
      return { ok: false, error: "rate_limited" };
    }

    const result = await createOnlineBooking({
      shopId: shop.id,
      serviceId: parsed.data.serviceId,
      staffId: parsed.data.staffId,
      date: parsed.data.date,
      time: parsed.data.time,
      customerId: customer.id,
      customerName,
      customerPhone: customer.phone,
    });
    if (!result.ok) return { ok: false, error: toActionBookingError(result.error) };

    // Only remember a new name once it was used for a real booking. The
    // booking already exists, so a failure here must not turn into an error.
    if (given && given !== customer.name) {
      await updateCustomerName(customer.id, given).catch((e) => logError("updateCustomerName", e));
    }

    const b = result.booking;
    const db = adminDb();
    const [service, staff] = await Promise.all([
      db.from("services").select("name").eq("shop_id", shop.id).eq("id", b.serviceId).single(),
      db.from("staff").select("name").eq("shop_id", shop.id).eq("id", b.staffId).single(),
    ]);
    if (service.error) throw service.error;
    if (staff.error) throw staff.error;

    return {
      ok: true,
      booking: {
        id: b.id,
        serviceName: service.data.name as string,
        staffName: staff.data.name as string,
        startAt: new Date(b.startAt).toISOString(),
        endAt: new Date(b.endAt).toISOString(),
        priceGel: Number(b.priceGel),
        cancelPath: `/c/${b.cancelToken}`,
      },
    };
  } catch (e) {
    logError("createBooking", e);
    return { ok: false, error: "unknown" };
  }
}

// ---------------------------------------------------------------------------

const cancelInput = z.object({ token: z.string().max(100) });

export async function cancelBookingAction(input: CancelBookingInput): Promise<CancelResult> {
  const parsed = cancelInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "not_found" };
  try {
    const { shop } = await requestContext();
    if (!shop) return { ok: false, error: "not_found" };
    return await cancelBooking(shop.id, parsed.data.token);
  } catch (e) {
    logError("cancelBooking", e);
    return { ok: false, error: "unknown" };
  }
}
