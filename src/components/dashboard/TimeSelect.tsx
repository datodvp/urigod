"use client";

import { isLocalTime, minutesToTime, timeToMinutes } from "@/core/availability/time";
import { selectClass } from "./ui";

/**
 * 24-hour time picker as one native <select> ("HH:mm" values). Native
 * <input type="time"> shows AM/PM on some phones, so we build the list
 * ourselves. A current value that is off the step grid (e.g. 10:07 entered
 * elsewhere) is kept as an extra option so it is never silently changed.
 */
export function TimeSelect({
  id,
  value,
  onChange,
  step = 15,
  includeEndOfDay = false,
  ariaLabel,
  className = "",
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Minutes between options. */
  step?: number;
  /** Adds "23:59" (the latest allowed working-hours end). */
  includeEndOfDay?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const options: string[] = [];
  for (let m = 0; m < 1440; m += step) options.push(minutesToTime(m));
  if (includeEndOfDay && !options.includes("23:59")) options.push("23:59");
  if (isLocalTime(value) && !options.includes(value)) {
    options.push(value);
    options.sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
  }

  return (
    <select
      id={id}
      value={value}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className={`${selectClass} tabular-nums ${className}`}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
}
