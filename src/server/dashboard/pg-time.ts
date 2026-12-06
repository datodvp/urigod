import "server-only";
import { minutesToTime, timeToMinutes } from "@/core/availability";

/** Postgres `time` ("10:00:00", or "24:00:00") → minutes from midnight. */
export function pgTimeToMinutes(value: string): number {
  const hhmm = value.slice(0, 5);
  return hhmm === "24:00" ? 1440 : timeToMinutes(hhmm);
}

/** Postgres `time` → "HH:mm" ("24:00:00" → "24:00"). */
export function pgTimeToLocal(value: string): string {
  return minutesToTime(pgTimeToMinutes(value));
}
