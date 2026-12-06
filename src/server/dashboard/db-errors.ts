import "server-only";
import { maskPhonesIn } from "@/lib/phone";

type DbError = { code?: string | null; message?: string | null } | null | undefined;

/**
 * A business error raised by our SQL functions/triggers
 * (`raise exception '<code>' using errcode = 'P0001'`), if it is one of
 * `expected`; otherwise null (→ treat as unexpected).
 */
export function businessError<const T extends string>(
  error: DbError,
  expected: readonly T[],
): T | null {
  if (!error || error.code !== "P0001") return null;
  const message = error.message ?? "";
  return (expected as readonly string[]).includes(message) ? (message as T) : null;
}

/** 23P01: bookings_no_overlap (a non-cancelled booking already holds the time). */
export function isExclusionViolation(error: DbError): boolean {
  return error?.code === "23P01";
}

/** 23503: composite FK, e.g. a staff/service id from another shop. */
export function isForeignKeyViolation(error: DbError): boolean {
  return error?.code === "23503";
}

/** 23514: a CHECK constraint (name length, settings, …). */
export function isCheckViolation(error: DbError): boolean {
  return error?.code === "23514";
}

/** 23505: a unique constraint (shop slug, custom domain, …). */
export function isUniqueViolation(error: DbError): boolean {
  return error?.code === "23505";
}

/**
 * Logs message + code only (no details/hints/row data), with phone numbers
 * masked. `scope` prefixes the line ("dashboard", "admin").
 */
export function logActionError(action: string, error: unknown, scope = "dashboard"): void {
  const detail =
    error && typeof error === "object" && "message" in error
      ? {
          message: maskPhonesIn(String((error as { message: unknown }).message)),
          code: (error as { code?: unknown }).code,
        }
      : maskPhonesIn(String(error));
  console.error(`[${scope} ${action}] failed`, detail);
}
