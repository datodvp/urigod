"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createShopAction } from "@/app/admin/actions/shops";
import { slugProblem, suggestSlug } from "@/lib/slug";
import { Alert, Field, Spinner, inputClass, saveButton } from "../dashboard/ui";
import { useAction, useErrorText } from "../dashboard/useAction";
import { setPendingInvite } from "./pending-invite";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * "/shops/new": name, slug (suggested from the name until edited by hand,
 * checked live with slugProblem), optional owner email. On success the shop
 * page opens and shows the invite link once (pending-invite.ts).
 */
export function CreateShopForm({ siteUrlPattern }: { siteUrlPattern: string }) {
  const t = useTranslations("admin.create");
  const errorText = useErrorText("admin.errors");
  const router = useRouter();
  const { run, pending, error, reset } = useAction();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const slugValue = slug.trim().toLowerCase();
  const problem = slugValue ? slugProblem(slugValue) : "invalid";
  const nameMissing = name.trim() === "";
  const emailInvalid = email.trim() !== "" && !EMAIL_RE.test(email.trim());

  const slugError =
    error === "slug_taken" || error === "slug_reserved"
      ? errorText(error)
      : slugValue && problem === "reserved"
        ? t("slugReserved")
        : slugValue && problem === "invalid"
          ? t("slugInvalid")
          : submitted && !slugValue
            ? t("slugRequired")
            : null;
  const formError = error && error !== "slug_taken" && error !== "slug_reserved" ? error : null;

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (nameMissing || problem || emailInvalid) return;
        const ownerEmail = email.trim();
        run(
          () =>
            createShopAction({
              name: name.trim(),
              slug: slugValue,
              ownerEmail: ownerEmail || undefined,
            }),
          (result) => {
            if (ownerEmail) {
              setPendingInvite({
                shopId: result.data.id,
                email: ownerEmail.toLowerCase(),
                invite: result.data.invite,
                inviteFailed: result.data.inviteFailed,
                inviteError: result.data.inviteError,
              });
            }
            router.push(`/shops/${result.data.id}`);
          },
        );
      }}
    >
      <Field
        label={t("name")}
        htmlFor="shop-name"
        error={submitted && nameMissing ? t("nameRequired") : null}
      >
        <input
          id="shop-name"
          autoComplete="off"
          maxLength={100}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            reset();
            if (!slugEdited) setSlug(suggestSlug(e.target.value));
          }}
          className={inputClass}
        />
      </Field>
      <Field
        label={t("slug")}
        htmlFor="shop-slug"
        error={slugError}
        hint={
          <>
            {t("slugHint")}
            {slugValue && !problem && (
              <span className="mt-0.5 block font-medium break-all text-neutral-800">
                {siteUrlPattern.replace("{slug}", slugValue)}
              </span>
            )}
          </>
        }
      >
        <input
          id="shop-slug"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={40}
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value.toLowerCase());
            reset();
            setSlugEdited(e.target.value !== "");
          }}
          className={inputClass}
        />
      </Field>
      <Field
        label={t("ownerEmail")}
        htmlFor="owner-email"
        hint={t("ownerEmailHint")}
        error={submitted && emailInvalid ? t("emailInvalid") : null}
      >
        <input
          id="owner-email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
        />
      </Field>
      {formError && <Alert>{errorText(formError)}</Alert>}
      <button type="submit" disabled={pending} className={saveButton}>
        {pending && <Spinner />}
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
