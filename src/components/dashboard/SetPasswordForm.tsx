"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setPasswordAction } from "@/app/dashboard/actions/password";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from "@/lib/dashboard-contract";
import { Alert, Field, Spinner, inputClass, primaryButton } from "./ui";
import { useErrorText } from "./useAction";

type LocalProblem = "too_short" | "too_long" | "mismatch";

function localProblem(password: string, repeat: string): LocalProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "too_short";
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return "too_long";
  if (password !== repeat) return "mismatch";
  return null;
}

/**
 * New password + repeat after an invite / reset link (/set-password).
 * Mirrors the server rules (PASSWORD_MIN_LENGTH chars, PASSWORD_MAX_BYTES
 * UTF-8 bytes) for instant feedback; the server checks again.
 */
export function SetPasswordForm() {
  const t = useTranslations("dashboard.setPassword");
  const errorText = useErrorText();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const problem = localProblem(password, repeat);
  const problemText =
    problem === "too_short"
      ? t("tooShort", { min: PASSWORD_MIN_LENGTH })
      : problem === "too_long"
        ? t("tooLong")
        : problem === "mismatch"
          ? t("mismatch")
          : null;

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (problem) return;
        setError(null);
        startTransition(async () => {
          try {
            const result = await setPasswordAction({ password });
            if (result.ok) {
              router.replace("/");
              router.refresh();
            } else if (result.error === "unauthorized") {
              router.replace("/login?error=link_invalid");
            } else {
              setError(result.error);
            }
          } catch {
            setError("network");
          }
        });
      }}
    >
      <Field
        label={t("password")}
        htmlFor="new-password"
        hint={t("hint", { min: PASSWORD_MIN_LENGTH })}
        error={submitted && problem !== "mismatch" ? problemText : null}
      >
        <div className="relative">
          <input
            id="new-password"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} pr-24`}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            className="absolute inset-y-0 right-0 min-w-11 px-3 text-sm font-medium text-neutral-600"
          >
            {show ? t("hide") : t("show")}
          </button>
        </div>
      </Field>
      <Field
        label={t("repeat")}
        htmlFor="repeat-password"
        error={submitted && problem === "mismatch" ? problemText : null}
      >
        <input
          id="repeat-password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          className={inputClass}
        />
      </Field>
      {error && (
        <Alert>
          {error === "weak_password"
            ? t("weak", { min: PASSWORD_MIN_LENGTH })
            : error === "link_required"
              ? t("linkRequired")
              : errorText(error)}
        </Alert>
      )}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending && <Spinner />}
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
