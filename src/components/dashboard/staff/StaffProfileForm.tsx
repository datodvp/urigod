"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveStaffAction } from "@/app/dashboard/actions/staff";
import type { StaffListItem } from "@/lib/dashboard-contract";
import { Field, FormFooter, Switch, inputClass } from "../ui";
import { useAction } from "../useAction";

/** Name, sort order, active. Creating goes on to the edit page (photo, services, hours). */
export function StaffProfileForm({ staff }: { staff?: StaffListItem }) {
  const t = useTranslations("dashboard.staff");
  const router = useRouter();
  const { run, pending, error, success } = useAction();
  const [name, setName] = useState(staff?.name ?? "");
  const [sortOrder, setSortOrder] = useState(String(staff?.sortOrder ?? 0));
  const [active, setActive] = useState(staff?.active ?? true);
  const [errors, setErrors] = useState<{ name?: string; sortOrder?: string }>({});

  return (
    <form
      noValidate
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const s = Number(sortOrder);
        const next: typeof errors = {};
        if (!name.trim() || name.trim().length > 100) next.name = t("nameError");
        if (!Number.isInteger(s) || Math.abs(s) > 1_000_000) next.sortOrder = t("sortOrderError");
        setErrors(next);
        if (Object.keys(next).length) return;
        run(
          () =>
            saveStaffAction({
              ...(staff ? { id: staff.id } : {}),
              name: name.trim(),
              sortOrder: s,
              active,
            }),
          (r) => {
            if (!staff) router.replace(`/staff/${r.data.id}`);
          },
        );
      }}
    >
      <Field label={t("name")} htmlFor="staff-name" error={errors.name}>
        <input
          id="staff-name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!errors.name}
          className={inputClass}
        />
      </Field>
      <Field
        label={t("sortOrder")}
        htmlFor="staff-sort"
        hint={t("sortOrderHint")}
        error={errors.sortOrder}
      >
        <input
          id="staff-sort"
          type="number"
          inputMode="numeric"
          step={1}
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          className={inputClass}
        />
      </Field>
      <Switch
        id="staff-active"
        checked={active}
        onChange={setActive}
        label={t("active")}
        description={t("activeHint")}
      />
      <FormFooter
        pending={pending}
        error={error}
        success={success}
        label={staff ? undefined : t("create")}
      />
    </form>
  );
}
