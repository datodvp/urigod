"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import type { ActionResult, UploadError } from "@/lib/dashboard-contract";
import { resizeToWebp } from "./image-resize";
import { Spinner, smallButton } from "./ui";
import { useAction, useErrorText } from "./useAction";

/**
 * Logo / staff photo picker: choose → resize in the browser to ≤ 256 px WebP
 * (resizeToWebp) → preview → upload right away as FormData "file" (+ the
 * `fields`, e.g. staffId). Remove clears the image.
 */
export function ImageUpload({
  currentUrl,
  fallbackLetter,
  fields = {},
  upload,
  remove,
}: {
  currentUrl: string | null;
  fallbackLetter: string;
  fields?: Record<string, string>;
  upload: (formData: FormData) => Promise<ActionResult<{ url: string }, UploadError>>;
  remove: () => Promise<ActionResult>;
}) {
  const t = useTranslations("dashboard.image");
  const errorText = useErrorText();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const { run, pending, error, success, setError, reset } = useAction();
  const [preview, setPreview] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [lastOp, setLastOp] = useState<"upload" | "remove">("upload");

  // Free the object URL of the local preview.
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  const shown = preview ?? (removed ? null : currentUrl);
  const busy = pending || resizing;

  async function onFile(file: File | undefined) {
    if (!file) return;
    reset();
    setResizing(true);
    const resized = await resizeToWebp(file);
    setResizing(false);
    if (inputRef.current) inputRef.current.value = "";
    if (!resized.ok) {
      setError(resized.error);
      return;
    }
    setLastOp("upload");
    setPreview(URL.createObjectURL(resized.blob));
    setRemoved(false);
    const formData = new FormData();
    for (const [k, v] of Object.entries(fields)) formData.set(k, v);
    formData.set("file", new File([resized.blob], "image.webp", { type: "image/webp" }));
    run(
      () => upload(formData),
      undefined,
      () => setPreview(null),
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-4">
        {shown ? (
          // Pre-resized WebP from Storage (or the local preview); no image optimisation needed.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shown}
            alt={t("previewAlt")}
            width={80}
            height={80}
            className="size-20 shrink-0 rounded-full border border-neutral-200 object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="flex size-20 shrink-0 items-center justify-center rounded-full bg-neutral-200 text-2xl font-semibold text-neutral-700"
          >
            {fallbackLetter}
          </span>
        )}
        <div className="flex flex-wrap gap-2">
          <label
            htmlFor={inputId}
            aria-disabled={busy}
            className={`${smallButton} cursor-pointer aria-disabled:pointer-events-none aria-disabled:opacity-60`}
          >
            {busy && <Spinner />}
            {busy ? t("uploading") : shown ? t("change") : t("choose")}
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="image/*"
            disabled={busy}
            className="sr-only"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          {shown && !busy && (
            <button
              type="button"
              className={smallButton}
              onClick={() => {
                setPreview(null);
                setLastOp("remove");
                run(remove, () => setRemoved(true));
              }}
            >
              {t("remove")}
            </button>
          )}
        </div>
      </div>
      <p className="text-sm text-neutral-600">{t("hint")}</p>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {errorText(error)}
        </p>
      )}
      <p role="status" aria-live="polite" className="text-sm font-medium text-emerald-700">
        {success && !busy ? t(lastOp === "remove" ? "removed" : "saved") : ""}
      </p>
    </div>
  );
}
