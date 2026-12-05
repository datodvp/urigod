"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cancelBookingAction } from "@/app/s/[host]/actions";
import type { CancelPageBooking } from "@/lib/booking-contract";
import { BookingDetails, MapsLink } from "./BookingDetails";
import { formatPhone, useBookingFormat } from "./format";
import { Alert, Spinner, StepHeading, primaryButton, secondaryButton } from "./ui";

type View = "idle" | "confirming" | "cancelled" | "already" | "too_late" | "not_found";

export function CancelBooking({
  token,
  booking,
  shopPhone,
  address,
  display,
}: {
  token: string;
  booking: CancelPageBooking;
  /** Formatted on the server so hydration never depends on the browser's locale data. */
  display: { date: string; time: string; deadline: string };
  shopPhone: string | null;
  address: string | null;
}) {
  const t = useTranslations("cancel");
  const tb = useTranslations("booking");
  const f = useBookingFormat();
  const router = useRouter();
  const [view, setView] = useState<View>("idle");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  const durationMin = Math.round(
    (new Date(booking.endAt).getTime() - new Date(booking.startAt).getTime()) / 60_000,
  );
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: tb("summaryService"), value: booking.serviceName },
    { label: tb("summaryStaff"), value: booking.staffName },
    { label: tb("summaryDate"), value: display.date },
    { label: tb("summaryTime"), value: display.time },
    { label: tb("summaryDuration"), value: f.duration(durationMin) },
    { label: tb("summaryPrice"), value: f.price(booking.priceGel) },
  ];
  if (address) rows.push({ label: tb("summaryAddress"), value: <MapsLink address={address} /> });

  async function cancel() {
    setPending(true);
    setError(false);
    try {
      const result = await cancelBookingAction({ token });
      if (result.ok) setView("cancelled");
      else if (result.error === "already_cancelled") setView("already");
      else if (result.error === "too_late") setView("too_late");
      else if (result.error === "not_found") setView("not_found");
      else setError(true);
      if (result.ok || result.error !== "unknown") router.refresh();
    } catch {
      setError(true);
    }
    setPending(false);
  }

  const status =
    view === "cancelled"
      ? "cancelledNow"
      : view === "already" || booking.status === "cancelled"
        ? "alreadyCancelled"
        : view === "not_found"
          ? "notFound"
          : view === "too_late" || (booking.status === "booked" && !booking.canCancel)
            ? "tooLate"
            : booking.status !== "booked"
              ? "past"
              : null;

  const phoneLink = shopPhone && (
    <a href={`tel:${shopPhone}`} className={secondaryButton}>
      {t("callShop", { phone: formatPhone(shopPhone) })}
    </a>
  );

  return (
    <section className="flex flex-col gap-4">
      <StepHeading focus={false}>{t("title")}</StepHeading>
      <BookingDetails rows={rows} />

      {status === null ? (
        <>
          <p className="text-sm text-neutral-600">
            {t("deadline", {
              deadline: display.deadline,
            })}
          </p>
          {error && <Alert>{t("error")}</Alert>}
          {view === "confirming" ? (
            <div
              role="alertdialog"
              aria-labelledby="cancel-question"
              className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4"
            >
              <p id="cancel-question" className="font-medium">
                {t("confirmQuestion")}
              </p>
              <button
                type="button"
                autoFocus
                disabled={pending}
                onClick={() => void cancel()}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 font-semibold text-white active:bg-red-800 disabled:opacity-60"
              >
                {pending && <Spinner />}
                {pending ? t("cancelling") : t("confirmYes")}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => setView("idle")}
                className={secondaryButton}
              >
                {t("confirmNo")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setError(false);
                setView("confirming");
              }}
              className={secondaryButton}
            >
              {t("cancelButton")}
            </button>
          )}
        </>
      ) : (
        <>
          <Alert tone={status === "tooLate" || status === "notFound" ? "error" : "info"}>
            {t(status)}
          </Alert>
          {status === "tooLate" && phoneLink}
          <a href="/" className={primaryButton}>
            {t("bookNew")}
          </a>
        </>
      )}
    </section>
  );
}
