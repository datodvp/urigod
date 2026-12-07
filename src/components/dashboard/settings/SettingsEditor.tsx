"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { signOutAction } from "@/app/dashboard/actions/auth";
import {
  removeLogoAction,
  saveShopProfileAction,
  saveShopSettingsAction,
  uploadLogoAction,
} from "@/app/dashboard/actions/settings";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import type { SettingsPageData, ShopSettings } from "@/lib/dashboard-contract";
import { ImageUpload } from "../ImageUpload";
import { ChangePasswordForm } from "./ChangePasswordForm";
import { formatPhone, useDashboardFormat } from "../format";
import {
  Field,
  FormFooter,
  PageHeader,
  Section,
  inputClass,
  selectClass,
  smallButton,
} from "../ui";
import { useAction } from "../useAction";

/** Settings page: profile, logo, booking rules, account, change password. */
export function SettingsEditor({
  data,
  email,
  siteUrl,
}: {
  data: SettingsPageData;
  email: string | null;
  siteUrl: string;
}) {
  const t = useTranslations("dashboard.settings");
  const tp = useTranslations("dashboard.changePassword");
  return (
    <>
      <PageHeader title={t("title")} />
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-4">
          <Section title={t("profile")} description={t("profileHint")}>
            <ProfileForm profile={data.profile} />
          </Section>
          <Section title={t("logo")}>
            <ImageUpload
              currentUrl={data.profile.logoUrl}
              fallbackLetter={data.profile.name.charAt(0)}
              upload={uploadLogoAction}
              remove={removeLogoAction}
            />
          </Section>
        </div>
        <div className="flex flex-col gap-4">
          <Section title={t("rules")} description={t("rulesHint")}>
            <RulesForm settings={data.settings} />
          </Section>
          <Section title={t("account")}>
            <div className="flex flex-col gap-3 text-sm">
              {email && <p className="break-all text-neutral-700">{t("signedInAs", { email })}</p>}
              <a
                href={siteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center font-medium break-all text-sky-800 underline underline-offset-2"
              >
                {siteUrl.replace(/^https?:\/\//, "")}
              </a>
              <div className="flex items-center gap-3">
                <span className="text-neutral-700">{t("language")}</span>
                <LocaleSwitcher size="lg" />
              </div>
              <form action={signOutAction}>
                <button type="submit" className={smallButton}>
                  {t("signOut")}
                </button>
              </form>
            </div>
          </Section>
          <Section title={tp("title")} description={tp("hint")}>
            <ChangePasswordForm />
          </Section>
        </div>
      </div>
    </>
  );
}

function ProfileForm({ profile }: { profile: SettingsPageData["profile"] }) {
  const t = useTranslations("dashboard.settings");
  const { run, pending, error, success } = useAction();
  const [name, setName] = useState(profile.name);
  const [address, setAddress] = useState(profile.address ?? "");
  const [phone, setPhone] = useState(profile.phone ? formatPhone(profile.phone) : "");
  const [nameError, setNameError] = useState<string | null>(null);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setNameError(t("nameError"));
          return;
        }
        setNameError(null);
        run(() =>
          saveShopProfileAction({
            name: name.trim(),
            address: address.trim() || undefined,
            phone: phone.trim() || undefined,
          }),
        );
      }}
    >
      <Field label={t("name")} htmlFor="shop-name" error={nameError}>
        <input
          id="shop-name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Field label={t("address")} htmlFor="shop-address" hint={t("addressHint")}>
        <input
          id="shop-address"
          maxLength={200}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Field label={t("phone")} htmlFor="shop-phone" hint={t("phoneHint")}>
        <input
          id="shop-phone"
          type="tel"
          inputMode="tel"
          maxLength={40}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={inputClass}
        />
      </Field>
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        errorOverride={{ invalid_phone: t("phoneError") }}
      />
    </form>
  );
}

/** Option lists; a stored value that isn't in the list is added so it's never changed silently. */
const NOTICE = [0, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880];
const BUFFER = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const CUTOFF = [0, 30, 60, 120, 180, 360, 720, 1440, 2880];
const REMINDER = [60, 120, 180, 360, 720, 1440, 2880];

const withValue = (list: number[], value: number) =>
  list.includes(value) ? list : [...list, value].sort((a, b) => a - b);

function RulesForm({ settings }: { settings: ShopSettings }) {
  const t = useTranslations("dashboard.settings");
  const f = useDashboardFormat();
  const { run, pending, error, success, reset } = useAction();
  const [s, setS] = useState<ShopSettings>(settings);
  const [maxDays, setMaxDays] = useState(String(settings.max_days_ahead));
  const [maxDaysError, setMaxDaysError] = useState<string | null>(null);

  const set = <K extends keyof ShopSettings>(key: K, value: ShopSettings[K]) => {
    reset();
    setS((prev) => ({ ...prev, [key]: value }));
  };

  const select = (
    id: string,
    key: "min_notice_min" | "buffer_min" | "cancel_cutoff_min" | "reminder_before_min",
    list: number[],
    zeroLabel: string,
  ) => (
    <select
      id={id}
      value={s[key]}
      onChange={(e) => set(key, Number(e.target.value))}
      className={selectClass}
    >
      {withValue(list, s[key]).map((v) => (
        <option key={v} value={v}>
          {v === 0 ? zeroLabel : f.span(v)}
        </option>
      ))}
    </select>
  );

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const days = Number(maxDays);
        if (!Number.isInteger(days) || days < 1 || days > 90) {
          setMaxDaysError(t("maxDaysError"));
          return;
        }
        setMaxDaysError(null);
        run(() => saveShopSettingsAction({ ...s, max_days_ahead: days }));
      }}
    >
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-neutral-800">{t("slotStep")}</legend>
        <div className="flex gap-2">
          {([15, 30] as const).map((v) => (
            <label
              key={v}
              className="flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border border-neutral-300 font-medium has-checked:border-neutral-900 has-checked:bg-neutral-900 has-checked:text-white"
            >
              <input
                type="radio"
                name="slot_step"
                value={v}
                checked={s.slot_step === v}
                onChange={() => set("slot_step", v)}
                className="sr-only"
              />
              {f.span(v)}
            </label>
          ))}
        </div>
        <p className="text-sm text-neutral-600">{t("slotStepHint")}</p>
      </fieldset>
      <Field label={t("minNotice")} htmlFor="set-notice" hint={t("minNoticeHint")}>
        {select("set-notice", "min_notice_min", NOTICE, t("noMinimum"))}
      </Field>
      <Field
        label={t("maxDays")}
        htmlFor="set-maxdays"
        hint={t("maxDaysHint")}
        error={maxDaysError}
      >
        <div className="relative">
          <input
            id="set-maxdays"
            type="number"
            inputMode="numeric"
            min={1}
            max={90}
            value={maxDays}
            onChange={(e) => {
              reset();
              setMaxDays(e.target.value);
            }}
            className={`${inputClass} pr-16`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-neutral-500">
            {t("daysUnit")}
          </span>
        </div>
      </Field>
      <Field label={t("buffer")} htmlFor="set-buffer" hint={t("bufferHint")}>
        {select("set-buffer", "buffer_min", BUFFER, t("noBuffer"))}
      </Field>
      <Field label={t("cancelCutoff")} htmlFor="set-cutoff" hint={t("cancelCutoffHint")}>
        {select("set-cutoff", "cancel_cutoff_min", CUTOFF, t("untilStart"))}
      </Field>
      <Field label={t("reminder")} htmlFor="set-reminder" hint={t("reminderHint")}>
        {select("set-reminder", "reminder_before_min", REMINDER, t("atStart"))}
      </Field>
      <Field label={t("defaultLocale")} htmlFor="set-locale" hint={t("defaultLocaleHint")}>
        <select
          id="set-locale"
          value={s.default_locale}
          onChange={(e) => set("default_locale", e.target.value === "en" ? "en" : "ka")}
          className={selectClass}
        >
          <option value="ka">ქართული</option>
          <option value="en">English</option>
        </select>
      </Field>
      <FormFooter pending={pending} error={error} success={success} />
    </form>
  );
}
