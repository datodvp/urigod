"use client";

import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";
import { confirmLinkAction } from "@/app/dashboard/actions/password";
import { Spinner, primaryButton } from "./ui";

function ContinueButton() {
  const t = useTranslations("dashboard.confirmLink");
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={primaryButton}>
      {pending && <Spinner />}
      {pending ? t("continuing") : t("continue")}
    </button>
  );
}

/**
 * The "Continue" button of /auth/confirm. A plain form POST to the Server
 * Action (works without JavaScript): only this POST uses the one-time token,
 * so link previews (GET) can't burn it (D-32).
 */
export function ConfirmLinkForm({ tokenHash, type }: { tokenHash: string; type: string }) {
  return (
    <form action={confirmLinkAction} className="flex flex-col gap-4">
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <ContinueButton />
    </form>
  );
}
