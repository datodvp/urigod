"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { setWorkingHoursAction } from "@/app/dashboard/actions/staff";
import { minutesToTime, timeToMinutes } from "@/core/availability/time";
import { hasOverlappingRanges } from "@/core/schedule/schedule";
import type { WorkingRange } from "@/lib/dashboard-contract";
import { TimeSelect } from "../TimeSelect";
import { WEEK_ORDER, useDashboardFormat } from "../format";
import { FormFooter, smallButton } from "../ui";
import { useAction } from "../useAction";

type Range = { start: string; end: string };
type Week = Record<number, Range[]>;

function toWeek(hours: WorkingRange[]): Week {
  const week: Week = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
  for (const h of hours) week[h.weekday].push({ start: h.start, end: h.end });
  for (const d of Object.keys(week)) week[+d].sort((a, b) => a.start.localeCompare(b.start));
  return week;
}

/** Problem of one weekday: an end not after its start, or ranges that overlap or touch (D-20). */
function dayProblem(ranges: Range[]): "order" | "overlap" | null {
  if (ranges.some((r) => timeToMinutes(r.end) <= timeToMinutes(r.start))) return "order";
  const weekly = ranges.map((r) => ({
    weekday: 0,
    startMin: timeToMinutes(r.start),
    endMin: timeToMinutes(r.end),
  }));
  return hasOverlappingRanges(weekly) ? "overlap" : null;
}

/** A sensible next range for a day: 10:00–19:00, or one hour after the last range. */
function nextRange(ranges: Range[]): Range {
  if (ranges.length === 0) return { start: "10:00", end: "19:00" };
  const lastEnd = Math.max(...ranges.map((r) => timeToMinutes(r.end)));
  const start = Math.min(lastEnd + 60, 22 * 60);
  return { start: minutesToTime(start), end: minutesToTime(Math.min(start + 120, 23 * 60 + 45)) };
}

/**
 * Weekly working hours, Monday first. Each weekday has 0..n ranges (none =
 * day off). Saved as a whole week (setWorkingHoursAction). Ranges on one day
 * may not overlap or touch: checked here with the same pure function the
 * server uses (hasOverlappingRanges), and again by the DB.
 */
export function WorkingHoursEditor({ staffId, hours }: { staffId: string; hours: WorkingRange[] }) {
  const t = useTranslations("dashboard.hours");
  const f = useDashboardFormat();
  const { run, pending, error, success, reset } = useAction();
  const [week, setWeek] = useState<Week>(() => toWeek(hours));
  const [showProblems, setShowProblems] = useState(false);

  const problems = Object.fromEntries(WEEK_ORDER.map((d) => [d, dayProblem(week[d])]));
  const hasProblems = WEEK_ORDER.some((d) => problems[d]);

  const update = (day: number, ranges: Range[]) => {
    reset();
    setWeek((w) => ({ ...w, [day]: ranges }));
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setShowProblems(true);
        if (hasProblems) return;
        const ranges: WorkingRange[] = WEEK_ORDER.flatMap((weekday) =>
          week[weekday].map((r) => ({ weekday, start: r.start, end: r.end })),
        );
        run(() => setWorkingHoursAction({ staffId, ranges }));
      }}
    >
      <ul className="flex flex-col divide-y divide-neutral-200">
        {WEEK_ORDER.map((day) => {
          const ranges = week[day];
          const problem = showProblems ? problems[day] : null;
          const dayName = f.weekdayName(day);
          return (
            <li key={day} className="flex flex-col gap-2 py-3 first:pt-0">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-medium">{dayName}</h3>
                {ranges.length === 0 && (
                  <span className="text-sm text-neutral-500">{t("dayOff")}</span>
                )}
              </div>
              {ranges.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <TimeSelect
                    value={r.start}
                    onChange={(v) =>
                      update(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, start: v } : x)),
                      )
                    }
                    ariaLabel={t("startOf", { day: dayName })}
                    className="w-auto min-w-0 flex-1"
                  />
                  <span aria-hidden>–</span>
                  <TimeSelect
                    value={r.end}
                    includeEndOfDay
                    onChange={(v) =>
                      update(
                        day,
                        ranges.map((x, j) => (j === i ? { ...x, end: v } : x)),
                      )
                    }
                    ariaLabel={t("endOf", { day: dayName })}
                    className="w-auto min-w-0 flex-1"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      update(
                        day,
                        ranges.filter((_, j) => j !== i),
                      )
                    }
                    aria-label={t("removeRange", { day: dayName, range: `${r.start}–${r.end}` })}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-600 active:bg-neutral-100"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="size-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden
                    >
                      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              ))}
              {problem && (
                <p role="alert" className="text-sm text-red-700">
                  {problem === "order" ? t("orderError") : t("overlapError")}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => update(day, [...ranges, nextRange(ranges)])}
                >
                  {ranges.length ? t("addRange") : t("addHours")}
                </button>
                <button
                  type="button"
                  className={smallButton}
                  onClick={() => {
                    reset();
                    setWeek((w) => {
                      const copy: Week = { ...w };
                      for (const d of WEEK_ORDER)
                        if (d !== day) copy[d] = ranges.map((r) => ({ ...r }));
                      return copy;
                    });
                  }}
                >
                  {t("copyToAll")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {showProblems && hasProblems && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {t("fixProblems", {
            days: WEEK_ORDER.filter((d) => problems[d])
              .map((d) => f.weekdayName(d))
              .join(", "),
          })}
        </p>
      )}
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        errorOverride={{ overlapping_ranges: t("overlapError") }}
      />
    </form>
  );
}
