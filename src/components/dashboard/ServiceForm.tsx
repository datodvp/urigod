"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveServiceAction } from "@/app/dashboard/actions/services";
import type { ServiceItem } from "@/lib/dashboard-contract";
import { Field, FormFooter, Switch, inputClass } from "./ui";
import { useAction } from "./useAction";

type Errors = Partial<Record<"name" | "price" | "duration" | "sortOrder", string>>;

/**
 * Create / edit a service. Client checks mirror saveServiceInput (name 1–100,
 * price 0–99999.99 with ≤ 2 decimals, duration 5–600 in steps of 5). No
 * delete: the active switch hides it from booking. New services go back to
 * the list; edits stay with a "saved" message.
 */
export function ServiceForm({ service }: { service?: ServiceItem }) {
  const t = useTranslations("dashboard.services");
  const router = useRouter();
  const { run, pending, error, success } = useAction();
  const [name, setName] = useState(service?.name ?? "");
  const [price, setPrice] = useState(service ? String(service.priceGel) : "");
  const [duration, setDuration] = useState(service ? String(service.durationMin) : "30");
  const [sortOrder, setSortOrder] = useState(String(service?.sortOrder ?? 0));
  const [active, setActive] = useState(service?.active ?? true);
  const [errors, setErrors] = useState<Errors>({});

  function validate() {
    const e: Errors = {};
    const p = Number(price.replace(",", "."));
    const d = Number(duration);
    const s = Number(sortOrder);
    if (!name.trim() || name.trim().length > 100) e.name = t("nameError");
    if (
      price.trim() === "" ||
      !Number.isFinite(p) ||
      p < 0 ||
      p > 99999.99 ||
      Math.abs(Math.round(p * 100) - p * 100) > 1e-6
    ) {
      e.price = t("priceError");
    }
    if (!Number.isInteger(d) || d < 5 || d > 600 || d % 5 !== 0) e.duration = t("durationError");
    if (!Number.isInteger(s) || Math.abs(s) > 1_000_000) e.sortOrder = t("sortOrderError");
    setErrors(e);
    return Object.keys(e).length === 0 ? { p, d, s } : null;
  }

  return (
    <form
      noValidate
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const v = validate();
        if (!v) return;
        run(
          () =>
            saveServiceAction({
              ...(service ? { id: service.id } : {}),
              name: name.trim(),
              priceGel: v.p,
              durationMin: v.d,
              sortOrder: v.s,
              active,
            }),
          () => {
            if (!service) router.replace("/services");
          },
        );
      }}
    >
      <Field label={t("name")} htmlFor="svc-name" error={errors.name}>
        <input
          id="svc-name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name}
          className={inputClass}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("price")} htmlFor="svc-price" error={errors.price}>
          <div className="relative">
            <input
              id="svc-price"
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              aria-invalid={!!errors.price}
              className={`${inputClass} pr-8`}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-neutral-500">
              ₾
            </span>
          </div>
        </Field>
        <Field label={t("duration")} htmlFor="svc-duration" error={errors.duration}>
          <div className="relative">
            <input
              id="svc-duration"
              type="number"
              inputMode="numeric"
              min={5}
              max={600}
              step={5}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              aria-invalid={!!errors.duration}
              className={`${inputClass} pr-12`}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-neutral-500">
              {t("minUnit")}
            </span>
          </div>
        </Field>
      </div>
      <Field
        label={t("sortOrder")}
        htmlFor="svc-sort"
        hint={t("sortOrderHint")}
        error={errors.sortOrder}
      >
        <input
          id="svc-sort"
          type="number"
          inputMode="numeric"
          step={1}
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Switch
        id="svc-active"
        checked={active}
        onChange={setActive}
        label={t("active")}
        description={t("activeHint")}
      />
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        label={service ? undefined : t("create")}
      />
    </form>
  );
}
