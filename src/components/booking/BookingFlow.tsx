"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { getAvailabilityAction } from "@/app/s/[host]/actions";
import type { LocalDate } from "@/core/availability/types";
import {
  ANY_STAFF,
  type AvailabilityQueryInput,
  type AvailabilityResult,
  type BookingOptions,
  type BookingSummary,
  type CurrentCustomer,
} from "@/lib/booking-contract";
import { BookingDetails } from "./BookingDetails";
import { ConfirmStep, type SlotProblem } from "./ConfirmStep";
import { DoneScreen } from "./DoneScreen";
import { useBookingFormat } from "./format";
import { DateTimeStep, ServiceStep, StaffStep } from "./steps";
import { Alert, EmptyState, Spinner, StepHeading } from "./ui";

/*
 * Customer booking flow. A booking is service + professional + date/time,
 * chosen in one of three orders. Each step only offers what is still possible
 * given the choices of the steps before it; when an earlier choice changes,
 * later choices that no longer fit are dropped (with a notice).
 */

type Field = "service" | "staff" | "datetime";
type Mode = "service" | "staff" | "time";
type Step = "start" | Field | "confirm" | "done";

const PATHS: Record<Mode, Field[]> = {
  service: ["service", "datetime", "staff"],
  staff: ["staff", "service", "datetime"],
  time: ["datetime", "staff", "service"],
};

interface Selection {
  serviceId?: string;
  /** A staff id or ANY_STAFF. */
  staffId?: string;
  date?: LocalDate;
  time?: string;
}

function isSet(sel: Selection, field: Field): boolean {
  if (field === "service") return Boolean(sel.serviceId);
  if (field === "staff") return Boolean(sel.staffId);
  return Boolean(sel.date && sel.time);
}

function clear(sel: Selection, field: Field): Selection {
  if (field === "service") return { ...sel, serviceId: undefined };
  if (field === "staff") return { ...sel, staffId: undefined };
  return { ...sel, date: undefined, time: undefined };
}

/** Availability query from the given fields of the selection ("any" = no staffId). */
function toQuery(sel: Selection, fields: Field[]): AvailabilityQueryInput {
  const q: AvailabilityQueryInput = {};
  if (fields.includes("service") && sel.serviceId) q.serviceId = sel.serviceId;
  if (fields.includes("staff") && sel.staffId && sel.staffId !== ANY_STAFF) q.staffId = sel.staffId;
  if (fields.includes("datetime") && sel.date && sel.time) {
    q.date = sel.date;
    q.time = sel.time;
  }
  return q;
}

function stillValid(r: AvailabilityResult, sel: Selection, field: Field): boolean {
  if (field === "service")
    return Boolean(r.services.find((s) => s.id === sel.serviceId)?.available);
  if (field === "staff") {
    return sel.staffId === ANY_STAFF
      ? r.staff.some((s) => s.available)
      : Boolean(r.staff.find((s) => s.id === sel.staffId)?.available);
  }
  return (
    Boolean(r.dates.find((d) => d.date === sel.date)?.available) && r.slots.includes(sel.time ?? "")
  );
}

/** Drops later choices that no longer fit, re-checking after each drop. */
async function reconcile(
  sel: Selection,
  later: Field[],
): Promise<{ sel: Selection; dropped: boolean }> {
  let current = sel;
  let dropped = false;
  for (;;) {
    const toCheck = later.filter((f) => isSet(current, f));
    if (toCheck.length === 0) return { sel: current, dropped };
    const result = await getAvailabilityAction(toQuery(current, ["service", "staff", "datetime"]));
    const bad = toCheck.find((f) => !stillValid(result, current, f));
    if (!bad) return { sel: current, dropped };
    current = clear(current, bad);
    dropped = true;
  }
}

export function BookingFlow({
  options,
  customer: initialCustomer,
  address,
}: {
  options: BookingOptions;
  customer: CurrentCustomer | null;
  address: string | null;
}) {
  const t = useTranslations("booking");
  const f = useBookingFormat();
  const [mode, setMode] = useState<Mode | null>(null);
  const [step, setStep] = useState<Step>("start");
  const [sel, setSel] = useState<Selection>({});
  const [customer, setCustomer] = useState(initialCustomer);
  const [booking, setBooking] = useState<BookingSummary | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: "error" | "info" } | null>(null);
  const [pending, setPending] = useState(false);
  /** Focus step headings only after the customer has interacted. */
  const [interacted, setInteracted] = useState(false);
  /** Bumped to force a fresh availability fetch on the same step. */
  const [stepVersion, setStepVersion] = useState(0);

  const path = mode ? PATHS[mode] : [];

  function go(next: Step) {
    setInteracted(true);
    setStep(next);
    setStepVersion((v) => v + 1);
    window.scrollTo({ top: 0 });
  }

  function nextStep(s: Selection): Step {
    return path.find((field) => !isSet(s, field)) ?? "confirm";
  }

  function startMode(m: Mode) {
    setMode(m);
    setSel({});
    setNotice(null);
    setInteracted(true);
    setStep(PATHS[m][0]);
  }

  function startOver() {
    setMode(null);
    setSel({});
    setNotice(null);
    setBooking(null);
    go("start");
  }

  function back() {
    setNotice(null);
    if (step === "confirm") return go(path[path.length - 1]);
    const i = path.indexOf(step as Field);
    if (i > 0) return go(path[i - 1]);
    setMode(null);
    go("start");
  }

  async function choose(field: Field, patch: Selection) {
    let next: Selection = { ...sel, ...patch };
    const later = path.slice(path.indexOf(field) + 1).filter((f2) => isSet(next, f2));
    setNotice(null);
    if (later.length > 0) {
      setPending(true);
      try {
        const result = await reconcile(next, later);
        next = result.sel;
        if (result.dropped) setNotice({ text: t("selectionsReset"), tone: "info" });
      } catch {
        setNotice({ text: t("errors.unknown"), tone: "error" });
        setPending(false);
        return;
      }
      setPending(false);
    }
    setSel(next);
    go(nextStep(next));
  }

  function onSlotProblem(problem: SlotProblem) {
    setSel((s) => ({ ...s, time: undefined }));
    setNotice({ text: t(`errors.${problem}`), tone: "error" });
    go("datetime");
  }

  // -------------------------------------------------------------------------

  if (options.services.length === 0 || options.staff.length === 0) {
    return <EmptyState>{t("noServicesAtAll")}</EmptyState>;
  }

  if (step === "done" && booking) {
    return <DoneScreen booking={booking} address={address} onAgain={startOver} />;
  }

  if (step === "start" || !mode) {
    const choices: { mode: Mode; label: string; hint: string; icon: React.ReactNode }[] = [
      {
        mode: "service",
        label: t("startByService"),
        hint: t("startByServiceHint"),
        icon: <ScissorsIcon />,
      },
      {
        mode: "staff",
        label: t("startByStaff"),
        hint: t("startByStaffHint"),
        icon: <PersonIcon />,
      },
      { mode: "time", label: t("startByTime"), hint: t("startByTimeHint"), icon: <ClockIcon /> },
    ];
    return (
      <section className="flex flex-col gap-3">
        <StepHeading focus={interacted}>{t("startTitle")}</StepHeading>
        {choices.map((c) => (
          <button
            key={c.mode}
            type="button"
            onClick={() => startMode(c.mode)}
            className="flex min-h-20 w-full items-center gap-4 rounded-2xl border border-neutral-200 p-4 text-left shadow-sm active:bg-neutral-50"
          >
            <span
              aria-hidden
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white"
            >
              {c.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">{c.label}</span>
              <span className="block text-sm text-neutral-600">{c.hint}</span>
            </span>
          </button>
        ))}
      </section>
    );
  }

  const service = options.services.find((s) => s.id === sel.serviceId);
  const staffName =
    sel.staffId === ANY_STAFF
      ? t("anyStaff")
      : options.staff.find((s) => s.id === sel.staffId)?.name;
  const chipValue: Record<Field, string | undefined> = {
    service: service?.name,
    staff: staffName,
    datetime: sel.date && sel.time ? `${f.localDate(sel.date)} · ${sel.time}` : undefined,
  };
  const stepIndex = step === "confirm" ? path.length : path.indexOf(step as Field);
  const earlier = step === "confirm" ? path : path.slice(0, Math.max(stepIndex, 0));
  const query = toQuery(sel, earlier);
  const stepProps = { options, query, focus: interacted, disabled: pending };

  return (
    <div className="flex flex-col gap-4">
      <nav
        aria-label={t("yourChoice")}
        className="sticky top-0 z-10 -mx-4 -mt-4 flex items-center gap-1.5 border-b border-neutral-200 bg-white/95 px-4 py-2 backdrop-blur"
      >
        <button
          type="button"
          onClick={back}
          disabled={pending}
          aria-label={t("back")}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-full active:bg-neutral-100"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {path.some((field) => chipValue[field]) ? (
          // One row even at 360 px: chips shrink and truncate (full value in title / aria-label).
          <ul className="flex min-w-0 flex-1 flex-nowrap gap-1">
            {path.map((field) => {
              const value = chipValue[field];
              if (!value) return null;
              return (
                <li key={field} className="min-w-0 shrink">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setNotice(null);
                      go(field);
                    }}
                    aria-current={step === field ? "step" : undefined}
                    aria-label={t("change", { value })}
                    title={value}
                    className="flex min-h-11 max-w-full items-center gap-1 rounded-full border border-neutral-300 bg-white px-2.5 text-sm active:bg-neutral-100 aria-[current=step]:border-neutral-900 aria-[current=step]:bg-neutral-900 aria-[current=step]:text-white sm:px-3"
                  >
                    <span className="truncate">{value}</span>
                    <svg
                      aria-hidden
                      viewBox="0 0 24 24"
                      className="hidden size-3.5 shrink-0 opacity-60 sm:block"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path d="M4 20h4L19 9l-4-4L4 16v4z" strokeLinejoin="round" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </nav>

      {step !== "confirm" && (
        <p className="-mb-2 flex items-center gap-2 text-sm text-neutral-500">
          {t("stepOf", { current: stepIndex + 1, total: path.length })}
          {pending && <Spinner />}
        </p>
      )}

      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

      <div key={`${step}-${stepVersion}`}>
        {step === "service" && (
          <ServiceStep
            {...stepProps}
            selected={sel.serviceId}
            onPick={(serviceId) => void choose("service", { serviceId })}
          />
        )}
        {step === "staff" && (
          <StaffStep
            {...stepProps}
            selected={sel.staffId}
            onPick={(staffId) => void choose("staff", { staffId })}
          />
        )}
        {step === "datetime" && (
          <DateTimeStep
            {...stepProps}
            selectedDate={sel.date}
            selectedTime={sel.time}
            onPick={(date, time) => void choose("datetime", { date, time })}
          />
        )}
        {step === "confirm" && service && sel.staffId && sel.date && sel.time && (
          <ConfirmStep
            details={{
              serviceId: service.id,
              staffId: sel.staffId,
              date: sel.date,
              time: sel.time,
            }}
            summary={
              <BookingDetails
                rows={[
                  { label: t("summaryService"), value: service.name },
                  { label: t("summaryStaff"), value: staffName },
                  { label: t("summaryDate"), value: f.localDate(sel.date) },
                  { label: t("summaryTime"), value: sel.time },
                  { label: t("summaryDuration"), value: f.duration(service.durationMin) },
                  { label: t("summaryPrice"), value: f.price(service.priceGel) },
                ]}
              />
            }
            customer={customer}
            focus={interacted}
            onCustomer={setCustomer}
            onBooked={(b) => {
              setBooking(b);
              setNotice(null);
              go("done");
            }}
            onSlotProblem={onSlotProblem}
          />
        )}
      </div>

      <button
        type="button"
        onClick={startOver}
        disabled={pending}
        className="mx-auto min-h-11 px-3 text-sm text-neutral-600 underline underline-offset-2"
      >
        {t("startOver")}
      </button>
    </div>
  );
}

// Small inline icons (no icon library).

function ScissorsIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12" strokeLinecap="round" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" strokeLinecap="round" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
