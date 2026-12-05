"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createBookingAction, requestOtpAction, verifyOtpAction } from "@/app/s/[host]/actions";
import type { LocalDate } from "@/core/availability/types";
import type {
  BookingSummary,
  CreateBookingActionResult,
  CurrentCustomer,
} from "@/lib/booking-contract";
import { maskPhone } from "./format";
import { Alert, Spinner, StepHeading, inputClass, primaryButton } from "./ui";

export type SlotProblem = "slot_taken" | "slot_unavailable" | "too_soon" | "too_far";
const SLOT_PROBLEMS = new Set<string>(["slot_taken", "slot_unavailable", "too_soon", "too_far"]);

type Stage = "known" | "phone" | "code";

export interface ConfirmDetails {
  serviceId: string;
  staffId: string;
  date: LocalDate;
  time: string;
}

export function ConfirmStep({
  details,
  summary,
  customer,
  focus,
  onCustomer,
  onBooked,
  onSlotProblem,
}: {
  details: ConfirmDetails;
  summary: React.ReactNode;
  customer: CurrentCustomer | null;
  focus: boolean;
  onCustomer: (customer: CurrentCustomer) => void;
  onBooked: (booking: BookingSummary) => void;
  onSlotProblem: (problem: SlotProblem) => void;
}) {
  const t = useTranslations("booking");
  const ids = useId();
  const [stage, setStage] = useState<Stage>(customer ? "known" : "phone");
  const [name, setName] = useState(customer?.name ?? "");
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [resendLeft, setResendLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const id = setTimeout(() => setResendLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendLeft]);

  useEffect(() => {
    if (stage === "code") codeRef.current?.focus();
  }, [stage]);

  const errorText = (code: string) => t(`errors.${code}`);

  function nameOk(): boolean {
    if (name.trim()) return true;
    setError(t("nameRequired"));
    return false;
  }

  /** Returns true when the flow moved on (booked or sent back to the time step). */
  async function book(): Promise<boolean> {
    let result: CreateBookingActionResult;
    try {
      result = await createBookingAction({ ...details, name: name.trim() });
    } catch {
      setError(errorText("unknown"));
      return false;
    }
    if (result.ok) {
      onBooked(result.booking);
      return true;
    }
    if (SLOT_PROBLEMS.has(result.error)) {
      onSlotProblem(result.error as SlotProblem);
      return true;
    }
    if (result.error === "not_verified") {
      setStage("phone");
    }
    setError(errorText(result.error));
    return false;
  }

  async function confirmKnown(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!nameOk()) return;
    setPending(true);
    const moved = await book();
    if (!moved) setPending(false);
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setInfo(null);
    if (!nameOk()) return;
    setPending(true);
    try {
      const result = await requestOtpAction({ phone: stage === "code" ? sentTo : phone });
      if (result.ok) {
        if (stage === "code") setInfo(t("codeResent"));
        setSentTo(result.phone);
        setCode("");
        setResendLeft(result.resendAfterSec);
        setStage("code");
      } else {
        setError(errorText(result.error));
      }
    } catch {
      setError(errorText("unknown"));
    }
    setPending(false);
  }

  async function verify(value: string) {
    if (pending) return;
    setError(null);
    setInfo(null);
    if (!/^\d{4}$/.test(value)) {
      setError(errorText("invalid_code"));
      return;
    }
    setPending(true);
    try {
      const result = await verifyOtpAction({ phone: sentTo, code: value, name: name.trim() });
      if (!result.ok) {
        setError(errorText(result.error));
        setCode("");
        setPending(false);
        codeRef.current?.focus();
        return;
      }
      onCustomer(result.customer);
      const moved = await book();
      if (!moved) {
        // Verified now; a retry goes through the remembered-customer path.
        setStage("known");
        setPending(false);
      }
    } catch {
      setError(errorText("unknown"));
      setPending(false);
    }
  }

  const nameField = (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${ids}-name`} className="text-sm font-medium">
        {t("name")}
      </label>
      <input
        id={`${ids}-name`}
        name="name"
        autoComplete="name"
        maxLength={100}
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t("namePlaceholder")}
        className={inputClass}
      />
    </div>
  );

  return (
    <section className="flex flex-col gap-4">
      <StepHeading focus={focus}>{t("stepConfirm")}</StepHeading>
      {summary}

      {stage === "known" && customer && (
        <form onSubmit={confirmKnown} className="flex flex-col gap-3" noValidate>
          {nameField}
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-neutral-600">
              {t("bookingFor")}{" "}
              <span className="font-medium whitespace-nowrap text-neutral-900 tabular-nums">
                {maskPhone(customer.phone)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setName("");
                setStage("phone");
              }}
              className="min-h-11 shrink-0 px-1 text-neutral-600 underline underline-offset-2"
            >
              {t("notYou")}
            </button>
          </div>
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending && <Spinner />}
            {pending ? t("booking") : t("confirmBooking")}
          </button>
        </form>
      )}

      {stage === "phone" && (
        <form onSubmit={sendCode} className="flex flex-col gap-3" noValidate>
          {nameField}
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-phone`} className="text-sm font-medium">
              {t("phone")}
            </label>
            <input
              id={`${ids}-phone`}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={40}
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("phonePlaceholder")}
              aria-describedby={`${ids}-phone-hint`}
              className={`${inputClass} tabular-nums`}
            />
            <p id={`${ids}-phone-hint`} className="text-sm text-neutral-600">
              {t("phoneHint")}
            </p>
          </div>
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending && <Spinner />}
            {t("sendCode")}
          </button>
        </form>
      )}

      {stage === "code" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
          className="flex flex-col gap-3"
          noValidate
        >
          <p className="text-sm text-neutral-700">{t("codeSent", { phone: maskPhone(sentTo) })}</p>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${ids}-code`} className="text-sm font-medium">
              {t("code")}
            </label>
            <input
              ref={codeRef}
              id={`${ids}-code`}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={4}
              required
              value={code}
              readOnly={pending}
              aria-busy={pending}
              onChange={(e) => {
                const value = e.target.value.replace(/\D/g, "").slice(0, 4);
                setCode(value);
                if (value.length === 4) void verify(value);
              }}
              className={`${inputClass} text-center text-2xl tracking-[0.5em] tabular-nums`}
            />
          </div>
          {info && !error && <Alert tone="info">{info}</Alert>}
          {error && <Alert>{error}</Alert>}
          <button type="submit" disabled={pending} className={primaryButton}>
            {pending && <Spinner />}
            {pending ? t("booking") : t("verifyAndBook")}
          </button>
          <div className="flex items-center justify-between gap-2 text-sm">
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setError(null);
                setInfo(null);
                setCode("");
                setStage("phone");
              }}
              className="min-h-11 px-1 text-neutral-600 underline underline-offset-2"
            >
              {t("changePhone")}
            </button>
            <button
              type="button"
              disabled={pending || resendLeft > 0}
              onClick={() => void sendCode()}
              className="min-h-11 px-1 text-right text-neutral-900 underline underline-offset-2 disabled:text-neutral-400 disabled:no-underline"
            >
              {resendLeft > 0 ? t("resendIn", { seconds: resendLeft }) : t("resend")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
