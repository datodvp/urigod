"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { smallButton } from "../dashboard/ui";

/**
 * Copies `value` with navigator.clipboard. Shows "Copied" for 2 s; if the
 * clipboard is unavailable (non-secure context, denied), says so; the value
 * is always also visible next to it; with `selectOnFailId` that read-only
 * field is selected on failure, ready to copy by hand.
 */
export function CopyButton({
  value,
  label,
  className = smallButton,
  selectOnFailId,
}: {
  value: string;
  /** Accessible name, e.g. "Copy link"; the visible text is "Copy". */
  label?: string;
  className?: string;
  /** id of an <input> showing the value, selected when the clipboard fails. */
  selectOnFailId?: string;
}) {
  const t = useTranslations("admin.common");
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setState("copied");
        } catch {
          setState("failed");
          const input = selectOnFailId ? document.getElementById(selectOnFailId) : null;
          if (input instanceof HTMLInputElement) {
            input.focus();
            input.select();
          }
        }
      }}
      className={`${className} shrink-0`}
    >
      <span aria-live="polite">
        {state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("copy")}
      </span>
    </button>
  );
}
