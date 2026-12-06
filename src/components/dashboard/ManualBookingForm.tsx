"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createManualBookingAction } from "@/app/dashboard/actions/bookings";
import { isLocalDate } from "@/core/availability/time";
import type { ManualBookingOptions } from "@/lib/dashboard-contract";
import { TimeSelect } from "./TimeSelect";
import { addMinutesToTime, useDashboardFormat } from "./format";
import { EmptyState, Field, FormFooter, PageHeader, inputClass } from "./ui";
import { useAction } from "./useAction";

const pill =
  "flex min-h-11 items-center rounded-full border border-neutral-300 px-4 text-sm font-medium active:bg-neutral-100 aria-pressed:border-neutral-900 aria-pressed:bg-neutral-900 aria-pressed:text-white";

/**
 * Manual booking: staff → service (only the ones that staff member performs)
 * → date + any time (5-minute list) → optional name/phone. Working hours,
 * notice and grid are not enforced (owner's call); overlaps are (slot_taken).
 * On success: back to the calendar day of the booking.
 */
export function ManualBookingForm({
  options,
  initial,
}: {
  options: ManualBookingOptions;
  initial: { date: string; time: string; staffId: string };
}) {
  const t = useTranslations("dashboard.manual");
  const f = useDashboardFormat();
  const router = useRouter();
  const { run, pending, error, success } = useAction();
  const [staffId, setStaffId] = useState(initial.staffId);
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [missing, setMissing] = useState(false);

  const staff = options.staff.find((s) => s.id === staffId);
  const services = options.services.filter((s) => staff?.serviceIds.includes(s.id));
  const service = services.find((s) => s.id === serviceId);

  if (options.staff.length === 0) {
    return (
      <>
        <PageHeader title={t("title")} backHref="/" />
        <EmptyState>
          {t("noStaff")}{" "}
          <Link href="/staff" className="font-semibold underline underline-offset-2">
            {t("toStaff")}
          </Link>
        </EmptyState>
      </>
    );
  }

  // Contextual texts for the codes whose generic message would be misleading here.
  const errorOverride: Record<string, string> = {
    slot_taken: t("errors.slot_taken"),
    rate_limited: t("errors.rate_limited"),
    too_far: t("errors.too_far"),
    invalid_phone: t("errors.invalid_phone"),
  };

  return (
    <>
      <PageHeader title={t("title")} backHref={`/?view=day&date=${date}`} />
      <form
        noValidate
        className="flex max-w-xl flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!staffId || !serviceId || !isLocalDate(date)) {
            setMissing(true);
            return;
          }
          setMissing(false);
          run(
            () =>
              createManualBookingAction({
                staffId,
                serviceId,
                date,
                time,
                customerName: name.trim() || undefined,
                customerPhone: phone.trim() || undefined,
              }),
            () => router.push(`/?view=day&date=${date}`),
          );
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-neutral-800">{t("staff")}</legend>
          <div className="flex flex-wrap gap-2">
            {options.staff.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === staffId}
                onClick={() => {
                  setStaffId(s.id);
                  if (!s.serviceIds.includes(serviceId)) setServiceId("");
                }}
                className={pill}
              >
                {s.name}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-neutral-800">{t("service")}</legend>
          {services.length === 0 ? (
            <EmptyState>
              {t("noServicesForStaff")}{" "}
              <Link
                href={`/staff/${staffId}`}
                className="font-semibold underline underline-offset-2"
              >
                {t("editStaff")}
              </Link>
            </EmptyState>
          ) : (
            <ul className="flex flex-col gap-2">
              {services.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    aria-pressed={s.id === serviceId}
                    onClick={() => setServiceId(s.id)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-neutral-200 px-3 py-2 text-left active:bg-neutral-50 aria-pressed:border-neutral-900 aria-pressed:ring-1 aria-pressed:ring-neutral-900"
                  >
                    <span className="min-w-0 flex-1 font-medium break-words">{s.name}</span>
                    <span className="shrink-0 text-right text-sm text-neutral-600">
                      {f.duration(s.durationMin)} ·{" "}
                      <b className="text-neutral-900">{f.price(s.priceGel)}</b>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t("date")} htmlFor="mb-date">
            <input
              id="mb-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label={t("time")} htmlFor="mb-time">
            <TimeSelect id="mb-time" value={time} onChange={setTime} step={5} />
          </Field>
        </div>
        {service && (
          <p className="-mt-2 text-sm text-neutral-600">
            {t("endsAt", { time: addMinutesToTime(time, service.durationMin) })}
          </p>
        )}
        <p className="-mt-2 text-sm text-neutral-600">{t("rulesHint")}</p>

        <Field label={t("customerName")} htmlFor="mb-name" hint={t("optional")}>
          <input
            id="mb-name"
            autoComplete="off"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label={t("customerPhone")} htmlFor="mb-phone" hint={t("phoneHint")}>
          <input
            id="mb-phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="5XX XX XX XX"
            maxLength={40}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={inputClass}
          />
        </Field>

        {missing && (
          <p role="alert" className="text-sm text-red-700">
            {t("missing")}
          </p>
        )}
        <FormFooter
          pending={pending}
          error={error}
          success={success}
          label={t("submit")}
          errorOverride={errorOverride}
        />
      </form>
    </>
  );
}
