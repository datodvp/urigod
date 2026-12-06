import "server-only";
import { timeToMinutes } from "@/core/availability";
import { hasOverlappingRanges } from "@/core/schedule/schedule";
import type { ActionResult } from "@/lib/dashboard-contract";
import { userDb } from "../db/server";
import { fail, ownerAction } from "./action";
import { businessError, isCheckViolation, isForeignKeyViolation } from "./db-errors";
import {
  addTimeOffInput,
  idInput,
  saveServiceInput,
  saveStaffInput,
  setStaffServicesInput,
  setWorkingHoursInput,
  timeOffInstants,
} from "./schemas";

/*
 * Services, staff, staff↔services, working hours and time off. Every write
 * uses the owner's RLS session and is filtered by (or inserted with) the
 * owner's shop id. There is no delete for services or staff: deactivate.
 */

type Db = Awaited<ReturnType<typeof userDb>>;

/** True when the staff member exists in this shop (as seen through RLS). */
async function staffInShop(db: Db, shopId: string, staffId: string): Promise<boolean> {
  const { data, error } = await db
    .from("staff")
    .select("id")
    .eq("shop_id", shopId)
    .eq("id", staffId)
    .maybeSingle<{ id: string }>();
  if (error) throw error;
  return data !== null;
}

export function saveService(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return ownerAction("saveService", saveServiceInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    const row = {
      name: input.name,
      price_gel: input.priceGel,
      duration_min: input.durationMin,
      sort_order: input.sortOrder,
      active: input.active,
    };
    const { data, error } = input.id
      ? await db
          .from("services")
          .update(row)
          .eq("shop_id", shop.id)
          .eq("id", input.id)
          .select("id")
          .maybeSingle<{ id: string }>()
      : await db
          .from("services")
          .insert({ ...row, shop_id: shop.id })
          .select("id")
          .single<{ id: string }>();
    if (error) {
      if (isCheckViolation(error)) return fail("invalid_input");
      throw error;
    }
    if (!data) return fail("not_found");
    return { ok: true, data: { id: data.id } };
  });
}

export function saveStaff(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return ownerAction("saveStaff", saveStaffInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    const row = { name: input.name, sort_order: input.sortOrder, active: input.active };
    const { data, error } = input.id
      ? await db
          .from("staff")
          .update(row)
          .eq("shop_id", shop.id)
          .eq("id", input.id)
          .select("id")
          .maybeSingle<{ id: string }>()
      : await db
          .from("staff")
          .insert({ ...row, shop_id: shop.id })
          .select("id")
          .single<{ id: string }>();
    if (error) {
      if (isCheckViolation(error)) return fail("invalid_input");
      throw error;
    }
    if (!data) return fail("not_found");
    return { ok: true, data: { id: data.id } };
  });
}

/** Replaces the staff member's service set (public.set_staff_services, one transaction). */
export function setStaffServices(raw: unknown): Promise<ActionResult> {
  return ownerAction("setStaffServices", setStaffServicesInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    if (!(await staffInShop(db, shop.id, input.staffId))) return fail("not_found");
    const { error } = await db.rpc("set_staff_services", {
      p_staff_id: input.staffId,
      p_service_ids: input.serviceIds,
    });
    if (error) {
      const known = businessError(error, ["not_found", "invalid_input"]);
      if (known) return fail(known);
      // A service id from another shop fails the composite FK.
      if (isForeignKeyViolation(error)) return fail("invalid_input");
      throw error;
    }
    return { ok: true };
  });
}

/**
 * Replaces all working-hour ranges of a staff member
 * (public.set_working_hours, one transaction). Overlapping or touching
 * ranges on one weekday are rejected here first (friendly, no DB round trip)
 * and again in SQL.
 */
export function setWorkingHours(raw: unknown): Promise<ActionResult<void, "overlapping_ranges">> {
  return ownerAction("setWorkingHours", setWorkingHoursInput, raw, async ({ shop }, input) => {
    const weekly = input.ranges.map((r) => ({
      weekday: r.weekday,
      startMin: timeToMinutes(r.start),
      endMin: timeToMinutes(r.end),
    }));
    if (hasOverlappingRanges(weekly)) return fail("overlapping_ranges");

    const db = await userDb();
    if (!(await staffInShop(db, shop.id, input.staffId))) return fail("not_found");
    const { error } = await db.rpc("set_working_hours", {
      p_staff_id: input.staffId,
      p_ranges: input.ranges.map((r) => ({ weekday: r.weekday, start: r.start, end: r.end })),
    });
    if (error) {
      const known = businessError(error, ["not_found", "invalid_input", "overlapping_ranges"]);
      if (known) return fail(known);
      throw error;
    }
    return { ok: true };
  });
}

export function addTimeOff(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return ownerAction("addTimeOff", addTimeOffInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    if (!(await staffInShop(db, shop.id, input.staffId))) return fail("not_found");
    const { start, end } = timeOffInstants(input);
    const { data, error } = await db
      .from("time_off")
      .insert({
        shop_id: shop.id,
        staff_id: input.staffId,
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        reason: input.reason ?? null,
      })
      .select("id")
      .single<{ id: string }>();
    if (error) {
      if (isForeignKeyViolation(error)) return fail("not_found");
      if (isCheckViolation(error)) return fail("invalid_input");
      throw error;
    }
    return { ok: true, data: { id: data.id } };
  });
}

export function deleteTimeOff(raw: unknown): Promise<ActionResult> {
  return ownerAction("deleteTimeOff", idInput, raw, async ({ shop }, input) => {
    const db = await userDb();
    const { data, error } = await db
      .from("time_off")
      .delete()
      .eq("shop_id", shop.id)
      .eq("id", input.id)
      .select("id");
    if (error) throw error;
    if (!data || data.length === 0) return fail("not_found");
    return { ok: true };
  });
}
