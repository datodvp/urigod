"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { adminMfaEnrollAction, adminMfaVerifyAction } from "@/app/admin/actions/mfa";
import type { AdminMfaState, MfaEnrollment } from "@/lib/pilot-contract";
import { Alert, Field, Spinner, inputClass, primaryButton } from "../dashboard/ui";
import { useAction, useErrorText } from "../dashboard/useAction";
import { CopyButton } from "./CopyButton";

const CODE_LENGTH = 6;

/** "ABCDEFGH12345678" → "ABCD EFGH 1234 5678" (easier to type by hand). */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * Second sign-in step for platform admins (/mfa on the admin host).
 * - "enroll": no verified TOTP factor yet → Start (adminMfaEnrollAction) →
 *   QR code + manual key → 6-digit code (adminMfaVerifyAction with factorId).
 *   "already_enrolled" switches to the challenge.
 * - "challenge": just the code (adminMfaVerifyAction without factorId).
 * On success the session is aal2 → router.replace("/") + refresh.
 */
export function MfaForm({ initialMode }: { initialMode: Exclude<AdminMfaState, "done"> }) {
  const t = useTranslations("admin.mfa");
  const errorText = useErrorText("admin.errors");
  const router = useRouter();
  const [mode, setMode] = useState(initialMode);
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const enroll = useAction();

  function start() {
    setNotice(null);
    enroll.run(
      () => adminMfaEnrollAction(),
      (result) => setEnrollment(result.data),
      (code) => {
        if (code === "already_enrolled") {
          enroll.reset();
          setNotice(errorText(code));
          setMode("challenge");
          // Re-render the server page so its title becomes the challenge one.
          router.refresh();
        }
      },
    );
  }

  if (mode === "enroll" && !enrollment) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-neutral-700">{t("enrollIntro")}</p>
        {enroll.error && <Alert>{errorText(enroll.error)}</Alert>}
        <button type="button" onClick={start} disabled={enroll.pending} className={primaryButton}>
          {enroll.pending && <Spinner />}
          {enroll.pending ? t("starting") : t("start")}
        </button>
      </div>
    );
  }

  const onVerified = () => {
    router.replace("/");
    router.refresh();
  };

  if (mode === "enroll" && enrollment) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-neutral-800">{t("step1")}</p>
          {/* Supabase returns the QR code as an SVG data URL; no QR library needed. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={enrollment.qrCode}
            alt={t("qrAlt")}
            width={192}
            height={192}
            className="size-48 self-center rounded-xl border border-neutral-200 bg-white p-2"
          />
          <p className="text-sm text-neutral-600">{t("secretLabel")}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-neutral-100 px-3 py-2 font-mono text-sm break-all select-all">
              {groupSecret(enrollment.secret)}
            </code>
            <CopyButton value={enrollment.secret} label={t("copySecret")} />
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-neutral-800">{t("step2")}</p>
          <CodeForm factorId={enrollment.factorId} onVerified={onVerified} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {notice && <Alert tone="info">{notice}</Alert>}
      <CodeForm onVerified={onVerified} />
    </div>
  );
}

/** 6-digit code input → adminMfaVerifyAction. A wrong code clears the field. */
function CodeForm({ factorId, onVerified }: { factorId?: string; onVerified: () => void }) {
  const t = useTranslations("admin.mfa");
  const errorText = useErrorText("admin.errors");
  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const verify = useAction();

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length !== CODE_LENGTH) {
          setLocalError(true);
          return;
        }
        setLocalError(false);
        verify.run(
          () => adminMfaVerifyAction(factorId ? { factorId, code } : { code }),
          onVerified,
          (error) => {
            if (error === "invalid_code") {
              setCode("");
              inputRef.current?.focus();
            }
          },
        );
      }}
    >
      <Field label={t("code")} htmlFor="mfa-code" error={localError ? t("codeInvalid") : null}>
        <input
          ref={inputRef}
          id="mfa-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={CODE_LENGTH}
          autoFocus
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
            setLocalError(false);
          }}
          className={`${inputClass} text-center font-mono text-2xl tracking-[0.4em]`}
        />
      </Field>
      {verify.error && <Alert>{errorText(verify.error)}</Alert>}
      <button type="submit" disabled={verify.pending} className={primaryButton}>
        {verify.pending && <Spinner />}
        {verify.pending ? t("verifying") : t("verify")}
      </button>
    </form>
  );
}
