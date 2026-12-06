"use client";

import { useTranslations } from "next-intl";
import type { InviteLink } from "@/lib/admin-contract";
import { useBookingFormat } from "../booking/format";
import { smallButton } from "../dashboard/ui";
import { CopyButton } from "./CopyButton";

/**
 * Shows a one-time owner link once (D-29: no email is sent): read-only field
 * + Copy, the expiry, and how to send it. Never persisted anywhere; closing
 * the panel or reloading the page drops it.
 * `link: null` (invite of an account that already has a password) → a note
 * that the owner can sign in with their existing password.
 */
export function InviteLinkPanel({
  invite,
  email,
  onClose,
}: {
  invite: InviteLink;
  email?: string;
  onClose: () => void;
}) {
  const t = useTranslations("admin.invite");
  const f = useBookingFormat();

  if (!invite.link) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
      >
        <p>{t("noLinkNeeded")}</p>
        <button type="button" onClick={onClose} className={`${smallButton} self-start bg-white`}>
          {t("close")}
        </button>
      </div>
    );
  }

  const expires = invite.expiresAt
    ? `${f.instantDate(invite.expiresAt)}, ${f.instantTime(invite.expiresAt)}`
    : null;

  return (
    <section
      aria-labelledby="invite-panel-title"
      className="flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4"
    >
      <div>
        <h2 id="invite-panel-title" className="text-base font-semibold text-sky-950">
          {invite.kind === "recovery" ? t("recoveryTitle") : t("inviteTitle")}
        </h2>
        {email && <p className="mt-0.5 text-sm wrap-anywhere text-sky-900">{email}</p>}
      </div>
      <div className="flex gap-2">
        <label htmlFor="invite-link" className="sr-only">
          {t("linkLabel")}
        </label>
        <input
          id="invite-link"
          readOnly
          value={invite.link}
          onFocus={(e) => e.currentTarget.select()}
          className="block min-h-11 w-full min-w-0 rounded-lg border border-sky-300 bg-white px-3 font-mono text-sm text-neutral-800 outline-none focus:border-sky-700"
        />
        <CopyButton
          value={invite.link}
          label={t("copyLink")}
          selectOnFailId="invite-link"
          className={`${smallButton} bg-white`}
        />
      </div>
      {expires && <p className="text-sm text-sky-900">{t("expires", { at: expires })}</p>}
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-sky-900">
        <li>{t("guideSend")}</li>
        <li>{t("guideSingleUse")}</li>
        <li>{t("guidePreview")}</li>
      </ul>
      <button type="button" onClick={onClose} className={`${smallButton} self-start bg-white`}>
        {t("close")}
      </button>
    </section>
  );
}
