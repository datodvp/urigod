"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { setShopStatusAction } from "@/app/admin/actions/shops";
import type { ShopStatus } from "@/lib/admin-contract";
import { smallButton } from "../dashboard/ui";
import { useAction, useErrorText } from "../dashboard/useAction";
import { ConfirmDialog } from "./ConfirmDialog";

/**
 * Activate / deactivate a shop, always behind a confirmation that explains
 * the effects (inactive: booking site 404, no reminders, data kept).
 */
export function ShopStatusControl({ shopId, status }: { shopId: string; status: ShopStatus }) {
  const t = useTranslations("admin.statusControl");
  const errorText = useErrorText("admin.errors");
  const { run, pending, error, reset } = useAction();
  const [open, setOpen] = useState(false);
  const next: ShopStatus = status === "active" ? "inactive" : "active";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className={smallButton}
      >
        {next === "inactive" ? t("deactivate") : t("activate")}
      </button>
      <ConfirmDialog
        open={open}
        title={next === "inactive" ? t("deactivateTitle") : t("activateTitle")}
        confirmLabel={next === "inactive" ? t("deactivateConfirm") : t("activateConfirm")}
        tone={next === "inactive" ? "danger" : "primary"}
        pending={pending}
        error={error ? errorText(error) : null}
        onClose={() => setOpen(false)}
        onConfirm={() =>
          run(
            () => setShopStatusAction({ shopId, status: next }),
            () => setOpen(false),
          )
        }
      >
        {next === "inactive" ? (
          <ul className="flex list-disc flex-col gap-1 pl-5">
            <li>{t("effectSite")}</li>
            <li>{t("effectReminders")}</li>
            <li>{t("effectDashboard")}</li>
            <li>{t("effectKept")}</li>
          </ul>
        ) : (
          <p>{t("activateText")}</p>
        )}
      </ConfirmDialog>
    </>
  );
}
