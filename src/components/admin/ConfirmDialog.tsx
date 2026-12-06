"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { Alert, Spinner, dangerButton, primaryButton, secondaryButton } from "../dashboard/ui";

/**
 * Confirmation for consequential admin actions, in a native modal <dialog>
 * (focus trap, Esc closes): bottom sheet on phones, centred from sm.
 * The parent runs the action in onConfirm and closes on success; `error`
 * (already translated) is shown inside the dialog.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  tone = "danger",
  pending,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  tone?: "danger" | "primary";
  pending: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("admin.common");
  const ref = useRef<HTMLDialogElement>(null);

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
        if (e.target === e.currentTarget && !pending) e.currentTarget.close();
      }}
      aria-labelledby="confirm-dialog-title"
      className="m-0 mt-auto max-h-[90dvh] w-full max-w-none rounded-t-2xl bg-white p-0 text-neutral-900 backdrop:bg-black/40 sm:m-auto sm:max-w-md sm:rounded-2xl"
    >
      {open && (
        <div className="flex flex-col gap-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <h2 id="confirm-dialog-title" className="text-lg font-semibold">
            {title}
          </h2>
          {children && (
            <div className="flex flex-col gap-2 text-sm text-neutral-700">{children}</div>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button
              type="button"
              disabled={pending}
              onClick={onConfirm}
              className={`${tone === "danger" ? dangerButton : primaryButton} sm:w-auto sm:flex-1`}
            >
              {pending && <Spinner />}
              {confirmLabel}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => ref.current?.close()}
              className={`${secondaryButton} min-h-12 sm:w-auto sm:flex-1`}
            >
              {t("cancel")}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
