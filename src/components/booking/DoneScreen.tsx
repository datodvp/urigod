"use client";

import { useTranslations } from "next-intl";
import type { BookingSummary } from "@/lib/booking-contract";
import { BookingDetails, MapsLink } from "./BookingDetails";
import { useBookingFormat } from "./format";
import { StepHeading, primaryButton } from "./ui";

export function DoneScreen({
  booking,
  address,
  onAgain,
}: {
  booking: BookingSummary;
  address: string | null;
  onAgain: () => void;
}) {
  const t = useTranslations("booking");
  const f = useBookingFormat();
  const durationMin = Math.round(
    (new Date(booking.endAt).getTime() - new Date(booking.startAt).getTime()) / 60_000,
  );

  const rows: { label: string; value: React.ReactNode }[] = [
    { label: t("summaryService"), value: booking.serviceName },
    { label: t("summaryStaff"), value: booking.staffName },
    { label: t("summaryDate"), value: f.instantDate(booking.startAt) },
    { label: t("summaryTime"), value: f.instantTime(booking.startAt) },
    { label: t("summaryDuration"), value: f.duration(durationMin) },
    { label: t("summaryPrice"), value: f.price(booking.priceGel) },
  ];
  if (address) rows.push({ label: t("summaryAddress"), value: <MapsLink address={address} /> });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-green-600 text-white"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-6"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <StepHeading focus>{t("doneTitle")}</StepHeading>
      </div>
      <p className="text-neutral-700">{t("doneText")}</p>
      <BookingDetails rows={rows} />
      <p className="rounded-xl bg-neutral-100 p-3 text-sm text-neutral-700">{t("doneReminder")}</p>
      <button type="button" onClick={onAgain} className={primaryButton}>
        {t("bookAnother")}
      </button>
      <a
        href={booking.cancelPath}
        className="flex min-h-11 items-center justify-center text-sm text-neutral-600 underline underline-offset-2"
      >
        {t("doneCancelLink")}
      </a>
    </section>
  );
}
