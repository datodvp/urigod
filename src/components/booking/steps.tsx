"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import type { LocalDate } from "@/core/availability/types";
import {
  ANY_STAFF,
  type AvailabilityQueryInput,
  type BookingOptions,
} from "@/lib/booking-contract";
import { useBookingFormat } from "./format";
import { useAvailability } from "./useAvailability";
import { Avatar, EmptyState, LoadError, LoadingRows, StepHeading, optionButton } from "./ui";

interface StepProps {
  options: BookingOptions;
  /** Choices made in earlier steps of the current path. */
  query: AvailabilityQueryInput;
  focus: boolean;
  disabled: boolean;
}

// ---------------------------------------------------------------------------

export function ServiceStep({
  options,
  query,
  focus,
  disabled,
  selected,
  onPick,
}: StepProps & { selected?: string; onPick: (serviceId: string) => void }) {
  const t = useTranslations("booking");
  const f = useBookingFormat();
  const { data, failed, loading, retry } = useAvailability(query);
  const available = new Set(data?.services.filter((s) => s.available).map((s) => s.id));
  const services = options.services.filter((s) => available.has(s.id));

  return (
    <section className="flex flex-col gap-3">
      <StepHeading focus={focus}>{t("stepService")}</StepHeading>
      {loading ? (
        <LoadingRows rows={Math.min(options.services.length, 4) || 1} />
      ) : failed ? (
        <LoadError onRetry={retry} />
      ) : services.length === 0 ? (
        <EmptyState>{t("noServices")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {services.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={selected === s.id}
                onClick={() => onPick(s.id)}
                className={optionButton}
              >
                <span className="min-w-0 flex-1 font-medium break-words">{s.name}</span>
                <span className="shrink-0 text-right text-sm text-neutral-600">
                  <span className="block">{f.duration(s.durationMin)}</span>
                  <span className="block font-semibold text-neutral-900">
                    {f.price(s.priceGel)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

export function StaffStep({
  options,
  query,
  focus,
  disabled,
  selected,
  onPick,
}: StepProps & { selected?: string; onPick: (staffId: string) => void }) {
  const t = useTranslations("booking");
  const { data, failed, loading, retry } = useAvailability(query);
  const available = new Set(data?.staff.filter((s) => s.available).map((s) => s.id));
  const staff = options.staff.filter((s) => available.has(s.id));

  return (
    <section className="flex flex-col gap-3">
      <StepHeading focus={focus}>{t("stepStaff")}</StepHeading>
      {loading ? (
        <LoadingRows rows={Math.min(options.staff.length + 1, 4)} />
      ) : failed ? (
        <LoadError onRetry={retry} />
      ) : staff.length === 0 ? (
        <EmptyState>{t("noStaff")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          <li>
            <button
              type="button"
              disabled={disabled}
              aria-pressed={selected === ANY_STAFF}
              onClick={() => onPick(ANY_STAFF)}
              className={optionButton}
            >
              <span
                aria-hidden
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <circle cx="9" cy="8" r="3.5" />
                  <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" strokeLinecap="round" />
                  <path
                    d="M15.5 4.6a3.5 3.5 0 010 6.8M18 14.4c2.2.8 3.5 2.9 3.5 5.6"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t("anyStaff")}</span>
                <span className="block text-sm text-neutral-600">{t("anyStaffHint")}</span>
              </span>
            </button>
          </li>
          {staff.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={selected === s.id}
                onClick={() => onPick(s.id)}
                className={optionButton}
              >
                <Avatar name={s.name} photoUrl={s.photoUrl} />
                <span className="min-w-0 flex-1 font-medium break-words">{s.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

export function DateTimeStep({
  options,
  query,
  focus,
  disabled,
  selectedDate,
  selectedTime,
  onPick,
}: StepProps & {
  selectedDate?: LocalDate;
  selectedTime?: string;
  onPick: (date: LocalDate, time: string) => void;
}) {
  const t = useTranslations("booking");
  const f = useBookingFormat();
  const [viewDate, setViewDate] = useState<LocalDate | undefined>(selectedDate);

  const days = useAvailability(query);
  const availableDays = new Set(days.data?.dates.filter((d) => d.available).map((d) => d.date));
  // Keep the chosen day while it is still possible; otherwise the first possible day.
  const date = days.data
    ? viewDate && availableDays.has(viewDate)
      ? viewDate
      : options.window.find((d) => availableDays.has(d))
    : undefined;
  const slots = useAvailability(date ? { ...query, date } : null);

  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!date) return;
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-date="${date}"]`);
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [date]);

  const dayLabel = (d: LocalDate, i: number) =>
    i === 0 ? t("today") : i === 1 ? t("tomorrow") : f.weekdayShort(d);

  return (
    <section className="flex flex-col gap-3">
      <StepHeading focus={focus}>{t("stepDateTime")}</StepHeading>
      {days.failed ? (
        <LoadError onRetry={days.retry} />
      ) : days.loading ? (
        <LoadingRows rows={2} />
      ) : availableDays.size === 0 ? (
        <EmptyState>{t("noDays")}</EmptyState>
      ) : (
        <>
          <div
            ref={stripRef}
            role="group"
            aria-label={t("days")}
            className="-mx-4 flex snap-x scroll-px-4 [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1"
          >
            {options.window.map((d, i) => {
              const isAvailable = availableDays.has(d);
              const isSelected = d === date;
              return (
                <button
                  key={d}
                  type="button"
                  data-date={d}
                  disabled={!isAvailable || disabled}
                  aria-pressed={isSelected}
                  aria-label={f.localDate(d)}
                  onClick={() => setViewDate(d)}
                  className="flex min-h-16 min-w-16 shrink-0 snap-start flex-col items-center justify-center rounded-xl border border-neutral-200 px-2 text-sm disabled:border-neutral-100 disabled:bg-neutral-50 disabled:text-neutral-300 aria-pressed:border-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white"
                >
                  <span className="text-xs whitespace-nowrap">{dayLabel(d, i)}</span>
                  <span className="text-lg leading-tight font-semibold">{f.dayOfMonth(d)}</span>
                </button>
              );
            })}
          </div>

          <h3 className="text-sm font-medium text-neutral-600">
            {t("times")}
            {date ? ` · ${f.localDate(date)}` : ""}
          </h3>
          {slots.failed ? (
            <LoadError onRetry={slots.retry} />
          ) : slots.loading || !slots.data ? (
            <div role="status" className="grid grid-cols-4 gap-2">
              <span className="sr-only">{t("loading")}</span>
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="h-11 animate-pulse rounded-lg bg-neutral-100" />
              ))}
            </div>
          ) : slots.data.slots.length === 0 ? (
            <EmptyState>{t("noSlots")}</EmptyState>
          ) : (
            <ul className="grid grid-cols-4 gap-2">
              {slots.data.slots.map((time) => (
                <li key={time}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-pressed={date === selectedDate && time === selectedTime}
                    onClick={() => date && onPick(date, time)}
                    className="min-h-11 w-full rounded-lg border border-neutral-200 text-base font-medium tabular-nums active:bg-neutral-50 disabled:opacity-60 aria-pressed:border-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white"
                  >
                    {time}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
