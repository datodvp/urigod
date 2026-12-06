"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";

type AnyResult = { ok: true; data?: unknown } | { ok: false; error: string };

/**
 * Runs one dashboard Server Action with the shared UI rules:
 * - pending state (a transition) for the button;
 * - "unauthorized" (session expired) → router.replace("/login");
 * - any other failure → `error` (an error code, see useErrorText);
 * - a thrown action (network failure) → "network";
 * - success → `success` and the optional `onOk` callback.
 * The Server Action itself revalidates the dashboard, so pages re-render
 * with fresh data in the same round trip.
 */
export function useAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const run = useCallback(
    <R extends AnyResult>(
      call: () => Promise<R>,
      onOk?: (result: Extract<R, { ok: true }>) => void,
      onError?: (code: string) => void,
    ) => {
      setError(null);
      setSuccess(false);
      startTransition(async () => {
        let result: AnyResult;
        try {
          result = await call();
        } catch (e) {
          console.error(e);
          setError("network");
          onError?.("network");
          return;
        }
        if (!result.ok) {
          if (result.error === "unauthorized") {
            router.replace("/login");
            return;
          }
          setError(result.error);
          onError?.(result.error);
          return;
        }
        setSuccess(true);
        onOk?.(result as Extract<R, { ok: true }>);
      });
    },
    [router],
  );

  const reset = useCallback(() => {
    setError(null);
    setSuccess(false);
  }, []);

  return { run, pending, error, success, reset, setError };
}

/** Namespaces with an error-code → text map (each has an "unknown" key). */
export type ErrorNamespace = "dashboard.errors" | "admin.errors";

/** Error code → friendly text from `dashboard.errors` or `admin.errors` (unknown codes → generic text). */
export function useErrorText(namespace: ErrorNamespace = "dashboard.errors") {
  const t = useTranslations(namespace);
  return (code: string) => (t.has(code) ? t(code) : t("unknown"));
}
