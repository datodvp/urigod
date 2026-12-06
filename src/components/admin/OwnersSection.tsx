"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import {
  inviteOwnerAction,
  ownerAccessLinkAction,
  removeOwnerAction,
} from "@/app/admin/actions/owners";
import type { AdminShopDetail, InviteLink } from "@/lib/admin-contract";
import { useBookingFormat } from "../booking/format";
import {
  Alert,
  EmptyState,
  Field,
  Section,
  Spinner,
  inputClass,
  smallButton,
} from "../dashboard/ui";
import { useAction, useErrorText } from "../dashboard/useAction";
import { ConfirmDialog } from "./ConfirmDialog";
import { InviteLinkPanel } from "./InviteLinkPanel";
import { PendingInviteBadge } from "./badges";
import { clearPendingInvite, peekPendingInvite } from "./pending-invite";

type Owner = AdminShopDetail["owners"][number];
type Panel = { invite: InviteLink; email: string } | null;

/** Invite errors about the entered email, shown under the field. */
const FIELD_ERRORS = new Set(["already_owner", "owner_of_other_shop", "not_allowed"]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Owners of one shop: list (email, last sign-in, "password not set"),
 * invite form, per-owner one-time access link and remove (confirmed).
 * Any link made here (or by "create shop", handed over in memory) is shown
 * once in the InviteLinkPanel at the top of the section.
 */
export function OwnersSection({ shopId, owners }: { shopId: string; owners: Owner[] }) {
  const t = useTranslations("admin.owners");
  const errorText = useErrorText("admin.errors");
  const f = useBookingFormat();

  // Invite result from "create shop" (shown once, then forgotten).
  const [created] = useState(() => peekPendingInvite(shopId));
  const [panel, setPanel] = useState<Panel>(() =>
    created?.invite ? { invite: created.invite, email: created.email } : null,
  );
  const [createFailed, setCreateFailed] = useState(created?.inviteFailed ?? false);
  useEffect(() => clearPendingInvite(), []);

  const invite = useAction();
  const [email, setEmail] = useState(created?.inviteFailed ? created.email : "");
  const [emailError, setEmailError] = useState(false);

  const access = useAction();
  const [accessFor, setAccessFor] = useState<string | null>(null);

  const remove = useAction();
  const [removing, setRemoving] = useState<Owner | null>(null);

  return (
    <Section title={t("title")}>
      {panel && (
        <InviteLinkPanel invite={panel.invite} email={panel.email} onClose={() => setPanel(null)} />
      )}
      {createFailed && (
        <Alert>
          {t("createInviteFailed")}
          {created?.inviteError && created.inviteError !== "unknown"
            ? ` ${errorText(created.inviteError)}`
            : ""}
        </Alert>
      )}

      {owners.length === 0 ? (
        <EmptyState>{t("empty")}</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-100">
          {owners.map((owner) => (
            <li
              key={owner.userId}
              className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium wrap-anywhere">{owner.email}</span>
                  {owner.invitedPending && <PendingInviteBadge />}
                </p>
                <p className="text-sm text-neutral-600">
                  {owner.lastSignInAt
                    ? t("lastSignIn", {
                        at: `${f.instantDate(owner.lastSignInAt)}, ${f.instantTime(owner.lastSignInAt)}`,
                      })
                    : t("neverSignedIn")}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={access.pending}
                  onClick={() => {
                    setAccessFor(owner.userId);
                    access.run(
                      () => ownerAccessLinkAction({ shopId, userId: owner.userId }),
                      (r) => {
                        setPanel({ invite: r.data, email: owner.email });
                        setCreateFailed(false);
                      },
                    );
                  }}
                  className={smallButton}
                >
                  {access.pending && accessFor === owner.userId && <Spinner />}
                  {t("accessLink")}
                </button>
                <button
                  type="button"
                  disabled={owners.length < 2}
                  onClick={() => {
                    remove.reset();
                    setRemoving(owner);
                  }}
                  className={`${smallButton} text-red-700`}
                >
                  {t("remove")}
                </button>
              </div>
              {access.error && accessFor === owner.userId && (
                <p role="alert" className="text-sm text-red-700 sm:basis-full">
                  {errorText(access.error)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {owners.length === 1 && <p className="text-sm text-neutral-600">{t("lastOwnerHint")}</p>}

      <form
        noValidate
        className="flex flex-col gap-3 border-t border-neutral-100 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const value = email.trim();
          if (!EMAIL_RE.test(value)) {
            setEmailError(true);
            return;
          }
          setEmailError(false);
          invite.run(
            () => inviteOwnerAction({ shopId, email: value }),
            (r) => {
              setPanel({ invite: r.data, email: value.toLowerCase() });
              setCreateFailed(false);
              setEmail("");
            },
          );
        }}
      >
        <Field
          label={t("inviteLabel")}
          htmlFor="invite-email"
          hint={t("inviteHint")}
          error={
            emailError
              ? t("emailInvalid")
              : invite.error && FIELD_ERRORS.has(invite.error)
                ? errorText(invite.error)
                : null
          }
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                invite.reset();
              }}
              className={inputClass}
            />
            <button
              type="submit"
              disabled={invite.pending}
              className="flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-neutral-900 px-5 font-semibold text-white active:bg-neutral-700 disabled:opacity-60"
            >
              {invite.pending && <Spinner />}
              {t("invite")}
            </button>
          </div>
        </Field>
        {invite.error && !FIELD_ERRORS.has(invite.error) && (
          <Alert>{errorText(invite.error)}</Alert>
        )}
      </form>

      <ConfirmDialog
        open={removing !== null}
        title={t("removeTitle")}
        confirmLabel={t("removeConfirm")}
        pending={remove.pending}
        error={remove.error ? errorText(remove.error) : null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          remove.run(
            () => removeOwnerAction({ shopId, userId: removing.userId }),
            () => {
              // A link shown for this owner is useless now (no membership).
              if (panel?.email === removing.email) setPanel(null);
              setRemoving(null);
            },
          );
        }}
      >
        <p className="wrap-anywhere">{t("removeText", { email: removing?.email ?? "" })}</p>
      </ConfirmDialog>
    </Section>
  );
}
