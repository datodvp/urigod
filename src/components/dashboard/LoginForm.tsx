"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field, Spinner, inputClass, primaryButton } from "./ui";
import { useErrorText, type ErrorNamespace } from "./useAction";

type SignIn = (input: {
  email: string;
  password: string;
}) => Promise<{ ok: true } | { ok: false; error: string }>;

/**
 * Email + password sign-in, shared by the owner dashboard (signInAction) and
 * the super admin (adminSignInAction). The Server Action is passed in by the
 * page; on success the user goes to `redirectTo` (default "/"; the admin
 * login passes "/mfa", the second sign-in step).
 */
export function LoginForm({
  signIn,
  errorNamespace = "dashboard.errors",
  redirectTo = "/",
}: {
  signIn: SignIn;
  errorNamespace?: ErrorNamespace;
  redirectTo?: string;
}) {
  const t = useTranslations("dashboard.login");
  const errorText = useErrorText(errorNamespace);
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!email.trim() || !password) {
          setError("missing_fields");
          return;
        }
        setError(null);
        startTransition(async () => {
          try {
            const result = await signIn({ email, password });
            if (result.ok) {
              router.replace(redirectTo);
              router.refresh();
            } else {
              setError(result.error);
            }
          } catch {
            setError("network");
          }
        });
      }}
    >
      <Field label={t("email")} htmlFor="login-email">
        <input
          id="login-email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Field label={t("password")} htmlFor="login-password">
        <div className="relative">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} pr-24`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 min-w-11 px-3 text-sm font-medium text-neutral-600"
          >
            {showPassword ? t("hidePassword") : t("showPassword")}
          </button>
        </div>
      </Field>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error === "missing_fields" ? t("missingFields") : errorText(error)}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending && <Spinner />}
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
