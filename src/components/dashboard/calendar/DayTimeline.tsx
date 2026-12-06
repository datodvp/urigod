"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import {
  localDateOf,
  localMinutesOf,
  minutesToTime,
  timeToMinutes,
} from "@/core/availability/time";
import type { CalendarBooking, CalendarStaff, LocalDate } from "@/lib/dashboard-contract";
import { useDashboardFormat } from "../format";
import { Avatar } from "../ui";
import { SHOP_TZ, STATUS_STYLES, minutesOnDate } from "./calendar-utils";

/** Pixels per minute of the timeline (84 px per hour: a 15-minute booking is 21 px). */
const PX = 1.4;
const HOUR_PX = 60 * PX;

/** Current minute (client only; null on the server so hydration matches). */
function subscribeMinute(callback: () => void) {
  const id = setInterval(callback, 30_000);
  return () => clearInterval(id);
}
const minuteNow = () => Math.floor(Date.now() / 60_000);
const noMinute = () => null;

/**
 * Day view: one column per staff member (side by side, horizontally
 * scrollable on phones), a sticky time gutter and staff header. Grey =
 * outside working hours, hatched = time off. Tapping empty space opens the
 * manual booking form at that time (rounded down to 15 minutes).
 */
export function DayTimeline({
  date,
  today,
  staff,
  bookings,
  range,
  onOpen,
  onEmptyTap,
}: {
  date: LocalDate;
  today: LocalDate;
  staff: CalendarStaff[];
  bookings: CalendarBooking[];
  range: { startMin: number; endMin: number };
  onOpen: (bookingId: string) => void;
  onEmptyTap: (staffId: string, time: string) => void;
}) {
  const t = useTranslations("dashboard.calendar");
  const f = useDashboardFormat();
  const nowMinute = useSyncExternalStore(subscribeMinute, minuteNow, noMinute);

  const height = (range.endMin - range.startMin) * PX;
  const top = (min: number) => (min - range.startMin) * PX;
  const hours: number[] = [];
  for (let m = range.startMin; m < range.endMin; m += 60) hours.push(m);

  let nowTop: number | null = null;
  if (nowMinute !== null && date === today) {
    const now = new Date(nowMinute * 60_000);
    if (localDateOf(now, SHOP_TZ) === date) {
      const m = localMinutesOf(now, SHOP_TZ);
      if (m >= range.startMin && m <= range.endMin) nowTop = top(m);
    }
  }

  const single = staff.length === 1;

  return (
    <div className="max-h-[calc(100dvh-15rem)] min-h-80 overflow-auto rounded-xl border border-neutral-200 md:max-h-[calc(100dvh-11rem)]">
      <div
        className="grid"
        style={{
          gridTemplateColumns: `3rem repeat(${staff.length}, minmax(${single ? "12rem" : "9.5rem"}, 1fr))`,
        }}
      >
        {/* Header row */}
        <div className="sticky top-0 left-0 z-30 border-b border-neutral-200 bg-white" />
        {staff.map((s) => (
          <div
            key={s.id}
            className="sticky top-0 z-20 flex min-w-0 items-center gap-2 border-b border-l border-neutral-200 bg-white px-2 py-2"
          >
            <span className="origin-left scale-75">
              <Avatar name={s.name} photoUrl={s.photoUrl} />
            </span>
            <span className="-ml-2 min-w-0 truncate text-sm font-semibold">
              {s.name}
              {!s.active && (
                <span className="font-normal text-neutral-500"> · {t("inactiveStaff")}</span>
              )}
            </span>
          </div>
        ))}

        {/* Time gutter */}
        <div className="sticky left-0 z-10 bg-white" style={{ height }}>
          {hours.map((m) => (
            <span
              key={m}
              className="absolute right-1 -translate-y-1/2 text-[11px] text-neutral-500 tabular-nums first:translate-y-0"
              style={{ top: top(m) }}
            >
              {minutesToTime(m)}
            </span>
          ))}
        </div>

        {/* Staff columns */}
        {staff.map((s) => {
          const working = s.hours.filter((h) => h.date === date);
          const off = s.timeOff
            .map((o) => ({ ...o, m: minutesOnDate(o.startAt, o.endAt, date) }))
            .filter((o) => o.m);
          const mine = bookings
            .filter((b) => b.staffId === s.id)
            // Cancelled first, so live bookings are drawn on top of them.
            .sort((a, b) => Number(b.status === "cancelled") - Number(a.status === "cancelled"));

          return (
            <div
              key={s.id}
              className="relative cursor-pointer border-l border-neutral-200 bg-neutral-100"
              style={{ height }}
              onClick={(e) => {
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const min = range.startMin + Math.floor(y / PX / 15) * 15;
                onEmptyTap(s.id, minutesToTime(Math.min(Math.max(min, 0), 1425)));
              }}
            >
              {working.map((h) => {
                const start = Math.max(timeToMinutes(h.start), range.startMin);
                const end = Math.min(timeToMinutes(h.end), range.endMin);
                return (
                  <div
                    key={h.start}
                    className="absolute inset-x-0 bg-white"
                    style={{ top: top(start), height: (end - start) * PX }}
                  />
                );
              })}
              {off.map((o) => (
                <div
                  key={o.id}
                  className="absolute inset-x-0 overflow-hidden bg-[repeating-linear-gradient(135deg,#e5e5e5_0,#e5e5e5_6px,#f5f5f5_6px,#f5f5f5_12px)] px-2 py-1 text-xs text-neutral-600"
                  style={{
                    top: top(Math.max(o.m!.start, range.startMin)),
                    height:
                      (Math.min(o.m!.end, range.endMin) - Math.max(o.m!.start, range.startMin)) *
                      PX,
                  }}
                >
                  {t("timeOff")}
                  {o.reason ? ` · ${o.reason}` : ""}
                </div>
              ))}
              {/* Hour lines */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: `repeating-linear-gradient(to bottom, #e5e5e5 0, #e5e5e5 1px, transparent 1px, transparent ${HOUR_PX}px)`,
                }}
              />
              {nowTop !== null && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-[2] h-0.5 bg-red-500"
                  style={{ top: nowTop }}
                />
              )}
              {mine.map((b) => {
                const m = minutesOnDate(b.startAt, b.endAt, date);
                if (!m) return null;
                const start = Math.max(m.start, range.startMin);
                const end = Math.min(m.end, range.endMin);
                const h = Math.max((end - start) * PX, 18);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(b.id);
                    }}
                    className={`absolute inset-x-1 overflow-hidden rounded-md border-l-4 px-1.5 text-left text-xs leading-4 shadow-sm ${STATUS_STYLES[b.status]} ${b.status === "cancelled" ? "z-0" : "z-[1]"}`}
                    style={{ top: top(start) + 1, height: h - 2 }}
                  >
                    <span className="block truncate font-semibold tabular-nums">
                      {f.instantTime(b.startAt)} {b.serviceName}
                    </span>
                    {h >= 36 && (
                      <span className="block truncate">{b.customerName || t("walkIn")}</span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
