"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { setBookingStatusAction } from "@/app/dashboard/actions/bookings";
import { allowedTransitions } from "@/core/booking/status";
import type { BookingStatus, CalendarBooking } from "@/lib/dashboard-contract";
import { formatPhone, useDashboardFormat } from "../format";
import { Spinner, dangerButton, primaryButton, secondaryButton } from "../ui";
import { useAction, useErrorText } from "../useAction";
import { STATUS_BADGE } from "./calendar-utils";

/**
 * Booking details + status actions in a native modal <dialog> (focus trap,
 * Esc to close): a bottom sheet on phones, a centred dialog from sm.
 * Actions come from allowedTransitions(status); cancel asks for confirmation
 * because cancelled is final.
 */
export function BookingSheet({
  booking,
  staffName,
  onClose,
}: {
  booking: CalendarBooking | null;
  staffName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const open = booking !== null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        // A tap on the backdrop (outside the panel) closes the sheet.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      aria-labelledby="booking-sheet-title"
      className="m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-2xl bg-white p-0 text-neutral-900 backdrop:bg-black/40 sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      {booking && (
        // Remount per booking so confirmation and error state never leak between bookings.
        <SheetBody
          key={booking.id}
          booking={booking}
          staffName={staffName}
          onClose={() => ref.current?.close()}
        />
      )}
    </dialog>
  );
}

function SheetBody({
  booking,
  staffName,
  onClose,
}: {
  booking: CalendarBooking;
  staffName: string;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard.bookingSheet");
  const ts = useTranslations("dashboard.status");
  const f = useDashboardFormat();
  const errorText = useErrorText();
  const { run, pending, error, success, reset } = useAction();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [target, setTarget] = useState<BookingStatus | null>(null);

  const transitions = allowedTransitions(booking.status);
  const setStatus = (status: BookingStatus) => {
    setTarget(status);
    run(
      () => setBookingStatusAction({ bookingId: booking.id, status }),
      () => setConfirmCancel(false),
    );
  };
  const durationMin = Math.round(
    (new Date(booking.endAt).getTime() - new Date(booking.startAt).getTime()) / 60000,
  );

  const rows: { label: string; value: ReactNode }[] = [
    {
      label: t("when"),
      value: `${f.instantDate(booking.startAt)}, ${f.timeRange(f.instantTime(booking.startAt), f.instantTime(booking.endAt))}`,
    },
    { label: t("staff"), value: staffName },
    { label: t("customer"), value: booking.customerName || t("noName") },
    {
      label: t("phone"),
      value: booking.customerPhone ? (
        <a
          href={`tel:${booking.customerPhone}`}
          className="inline-flex min-h-11 items-center font-semibold text-sky-800 underline underline-offset-2"
        >
          {formatPhone(booking.customerPhone)}
        </a>
      ) : (
        t("noPhone")
      ),
    },
    { label: t("price"), value: f.price(booking.priceGel) },
    { label: t("duration"), value: f.duration(durationMin) },
    { label: t("source"), value: t(booking.source === "online" ? "sourceOnline" : "sourceManual") },
  ];

  return (
    <div className="flex flex-col gap-4 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="booking-sheet-title" className="text-lg font-semibold break-words">
            {booking.serviceName}
          </h2>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[booking.status]}`}
          >
            {ts(booking.status)}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          className="-mt-1 -mr-1 flex size-11 shrink-0 items-center justify-center rounded-full active:bg-neutral-100"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <dl className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 px-4">
        {rows.map((r) => (
          <div key={r.label} className="flex min-h-11 items-center justify-between gap-4 py-2">
            <dt className="shrink-0 text-sm text-neutral-600">{r.label}</dt>
            <dd className="min-w-0 text-right font-medium break-words">{r.value}</dd>
          </div>
        ))}
      </dl>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error === "slot_taken" ? t("undoSlotTaken") : errorText(error)}
        </p>
      )}
      <p
        role="status"
        aria-live="polite"
        className="text-sm font-medium text-emerald-700 empty:hidden"
      >
        {success && !pending ? t("updated") : ""}
      </p>

      {booking.status === "cancelled" ? (
        <p className="text-sm text-neutral-600">{t("cancelledFinal")}</p>
      ) : confirmCancel ? (
        <div className="flex flex-col gap-2 rounded-xl border border-red-200 p-3">
          <p className="text-sm font-medium">{t("cancelQuestion")}</p>
          <p className="text-sm text-neutral-600">{t("cancelHint")}</p>
          <button
            type="button"
            disabled={pending}
            onClick={() => setStatus("cancelled")}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 font-semibold text-white active:bg-red-800 disabled:opacity-60"
          >
            {pending && <Spinner />}
            {t("cancelYes")}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirmCancel(false)}
            className={secondaryButton}
          >
            {t("cancelNo")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {transitions.includes("done") && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setStatus("done")}
              className={primaryButton}
            >
              {pending && target === "done" && <Spinner />}
              {t("markDone")}
            </button>
          )}
          {transitions.includes("no_show") && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setStatus("no_show")}
              className={secondaryButton + " min-h-12"}
            >
              {pending && target === "no_show" && <Spinner />}
              {t("markNoShow")}
            </button>
          )}
          {transitions.includes("booked") && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setStatus("booked")}
              className={`${secondaryButton} col-span-2 min-h-12 gap-2`}
            >
              {pending && target === "booked" && <Spinner />}
              {t("undo")}
            </button>
          )}
          {transitions.includes("cancelled") && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                reset();
                setConfirmCancel(true);
              }}
              className={`${dangerButton} col-span-2`}
            >
              {t("cancelBooking")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
