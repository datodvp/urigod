"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { CalendarData } from "@/lib/dashboard-contract";
import { useDashboardFormat } from "../format";
import { EmptyState, PlusIcon } from "../ui";
import { BookingSheet } from "./BookingSheet";
import { DayTimeline } from "./DayTimeline";
import { WeekList } from "./WeekList";
import { calendarHref, minutesOnDate, shiftDate, visibleHours } from "./calendar-utils";

const chip =
  "flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium whitespace-nowrap aria-[current=true]:border-neutral-900 aria-[current=true]:bg-neutral-900 aria-[current=true]:text-white border-neutral-300 text-neutral-800 active:bg-neutral-100";

const iconButton =
  "flex size-11 shrink-0 items-center justify-center rounded-full border border-neutral-300 active:bg-neutral-100";

/**
 * Calendar page (client part). All navigation is URL-based
 * (?view&date&staff), so the server loader stays the single source of data;
 * only the booking sheet and the "show cancelled" toggle are local state.
 */
export function CalendarView({ data }: { data: CalendarData }) {
  const t = useTranslations("dashboard.calendar");
  const f = useDashboardFormat();
  const router = useRouter();
  const dateInput = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const { query, dates, today } = data;

  const cancelledCount = data.bookings.filter((b) => b.status === "cancelled").length;
  const bookings = showCancelled
    ? data.bookings
    : data.bookings.filter((b) => b.status !== "cancelled");
  const open = data.bookings.find((b) => b.id === openId) ?? null;
  const staffName = new Map(data.staff.map((s) => [s.id, s.name]));

  const label =
    query.view === "day"
      ? f.localDate(query.date)
      : `${f.localDate(dates[0])} – ${f.localDate(dates[dates.length - 1])}`;
  const newBookingHref = `/bookings/new?date=${query.view === "day" ? query.date : today}${
    query.staffId ? `&staff=${query.staffId}` : ""
  }`;
  const dayHasBookings =
    query.view === "day" && bookings.some((b) => minutesOnDate(b.startAt, b.endAt, query.date));

  return (
    <div className="flex flex-col gap-3">
      <h1 className="sr-only">{t("title")}</h1>

      {/* Date navigation */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
          <Link
            href={calendarHref(query, { date: shiftDate(query, -1) })}
            aria-label={query.view === "day" ? t("prevDay") : t("prevWeek")}
            className={iconButton}
          >
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
          <div className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={() => dateInput.current?.showPicker?.()}
              className="flex min-h-11 w-full items-center justify-center rounded-lg px-1 text-center text-sm font-semibold active:bg-neutral-100 sm:text-base"
              aria-label={t("pickDate", { date: label })}
            >
              <span className="truncate">{label}</span>
            </button>
            <input
              ref={dateInput}
              type="date"
              tabIndex={-1}
              aria-hidden
              value={query.date}
              onChange={(e) => {
                if (e.target.value) router.push(calendarHref(query, { date: e.target.value }));
              }}
              className="pointer-events-none absolute inset-0 opacity-0"
            />
          </div>
          <Link
            href={calendarHref(query, { date: shiftDate(query, 1) })}
            aria-label={query.view === "day" ? t("nextDay") : t("nextWeek")}
            className={iconButton}
          >
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <path d="M9 5l7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {!dates.includes(today) && (
            <Link href={calendarHref(query, { date: today })} className={chip}>
              {t("today")}
            </Link>
          )}
          <div
            role="group"
            aria-label={t("viewLabel")}
            className="flex rounded-full border border-neutral-300 p-0.5"
          >
            {(["day", "week"] as const).map((v) => (
              <Link
                key={v}
                href={calendarHref(query, { view: v })}
                aria-current={query.view === v}
                className="flex min-h-10 items-center rounded-full px-4 text-sm font-medium aria-[current=true]:bg-neutral-900 aria-[current=true]:text-white"
              >
                {t(v === "day" ? "viewDay" : "viewWeek")}
              </Link>
            ))}
          </div>
          <Link
            href={newBookingHref}
            className="hidden min-h-11 items-center gap-1 rounded-full bg-neutral-900 px-4 text-sm font-semibold text-white active:bg-neutral-700 md:flex"
          >
            <PlusIcon />
            {t("newBooking")}
          </Link>
        </div>
      </div>

      {/* Staff filter */}
      {data.staff.length > 0 && (
        <nav aria-label={t("staffFilter")} className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <ul className="flex gap-2">
            <li>
              <Link
                href={calendarHref(query, { staffId: undefined })}
                aria-current={!query.staffId}
                className={chip}
              >
                {t("allStaff")}
              </Link>
            </li>
            {data.staff.length > 1 || query.staffId
              ? data.staff.map((s) => (
                  <li key={s.id}>
                    <Link
                      href={calendarHref(query, { staffId: s.id })}
                      aria-current={query.staffId === s.id}
                      className={chip}
                    >
                      {s.name}
                    </Link>
                  </li>
                ))
              : null}
          </ul>
        </nav>
      )}

      {cancelledCount > 0 && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2 self-start text-sm text-neutral-700">
          <input
            type="checkbox"
            checked={showCancelled}
            onChange={(e) => setShowCancelled(e.target.checked)}
            className="size-5 accent-neutral-900"
          />
          {t("showCancelled", { count: cancelledCount })}
        </label>
      )}

      {data.staff.length === 0 ? (
        <EmptyState>
          {t("noStaff")}{" "}
          <Link href="/staff/new" className="font-semibold underline underline-offset-2">
            {t("addStaff")}
          </Link>
        </EmptyState>
      ) : query.view === "day" ? (
        <>
          {!dayHasBookings && <p className="text-sm text-neutral-600">{t("noBookingsDay")}</p>}
          <DayTimeline
            date={query.date}
            today={today}
            staff={data.staff}
            bookings={bookings}
            range={visibleHours(data.staff, bookings, query.date)}
            onOpen={setOpenId}
            onEmptyTap={(staffId, time) =>
              router.push(`/bookings/new?date=${query.date}&time=${time}&staff=${staffId}`)
            }
          />
          <p className="text-xs text-neutral-500">{t("tapHint")}</p>
        </>
      ) : (
        <WeekList
          query={query}
          dates={dates}
          today={today}
          staff={data.staff}
          bookings={bookings}
          onOpen={setOpenId}
        />
      )}

      {/* New booking: floating button on phones (above the tab bar) */}
      <Link
        href={newBookingHref}
        aria-label={t("newBooking")}
        className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex size-14 items-center justify-center rounded-full bg-neutral-900 text-white shadow-lg active:bg-neutral-700 md:hidden"
      >
        <PlusIcon className="size-7" />
      </Link>

      <BookingSheet
        booking={open}
        staffName={open ? (staffName.get(open.staffId) ?? "") : ""}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}
