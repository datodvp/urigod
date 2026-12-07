"use client";

import { useTranslations } from "next-intl";
import { type ChangeEvent, useState } from "react";
import { changePasswordAction } from "@/app/dashboard/actions/password";
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from "@/lib/dashboard-contract";
import { Field, FormFooter, inputClass } from "../ui";
import { useAction } from "../useAction";

type LocalProblem = "current_missing" | "too_short" | "too_long" | "mismatch";

function localProblem(current: string, next: string, repeat: string): LocalProblem | null {
  if (!current) return "current_missing";
  if (next.length < PASSWORD_MIN_LENGTH) return "too_short";
  if (new TextEncoder().encode(next).length > PASSWORD_MAX_BYTES) return "too_long";
  if (next !== repeat) return "mismatch";
  return null;
}

/**
 * "Change password" card on /settings: current + new + repeat →
 * changePasswordAction. Mirrors the server length rules for instant feedback;
 * the server checks again and re-verifies the current password. On success
 * the fields are cleared and a "changed" line is shown.
 */
export function ChangePasswordForm() {
  const t = useTranslations("dashboard.changePassword");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const { run, pending, error, success, reset } = useAction();

  const problem = localProblem(current, next, repeat);
  const showProblem = submitted ? problem : null;
  const edit = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    if (success || error) reset();
  };
  const type = show ? "text" : "password";

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (problem) return;
        run(
          () => changePasswordAction({ currentPassword: current, newPassword: next }),
          () => {
            setCurrent("");
            setNext("");
            setRepeat("");
            setSubmitted(false);
            setShow(false);
          },
        );
      }}
    >
      <Field
        label={t("current")}
        htmlFor="current-password"
        error={showProblem === "current_missing" ? t("currentMissing") : null}
      >
        <div className="relative">
          <input
            id="current-password"
            type={type}
            autoComplete="current-password"
            value={current}
            onChange={edit(setCurrent)}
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
        label={t("next")}
        htmlFor="change-new-password"
        hint={t("nextHint", { min: PASSWORD_MIN_LENGTH })}
        error={
          showProblem === "too_short"
            ? t("tooShort", { min: PASSWORD_MIN_LENGTH })
            : showProblem === "too_long"
              ? t("tooLong")
              : null
        }
      >
        <input
          id="change-new-password"
          type={type}
          autoComplete="new-password"
          value={next}
          onChange={edit(setNext)}
          className={inputClass}
        />
      </Field>
      <Field
        label={t("repeat")}
        htmlFor="change-repeat-password"
        error={showProblem === "mismatch" ? t("mismatch") : null}
      >
        <input
          id="change-repeat-password"
          type={type}
          autoComplete="new-password"
          value={repeat}
          onChange={edit(setRepeat)}
          className={inputClass}
        />
      </Field>
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        label={t("submit")}
        successText={t("saved")}
      />
    </form>
  );
}
