"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  removeStaffPhotoAction,
  setStaffServicesAction,
  uploadStaffPhotoAction,
} from "@/app/dashboard/actions/staff";
import type { StaffDetail } from "@/lib/dashboard-contract";
import { ImageUpload } from "../ImageUpload";
import { EmptyState, FormFooter, PageHeader, Section } from "../ui";
import { useAction } from "../useAction";
import { StaffProfileForm } from "./StaffProfileForm";
import { TimeOffSection } from "./TimeOffSection";
import { WorkingHoursEditor } from "./WorkingHoursEditor";

/** Staff edit page: profile, photo, services, working hours, time off (each saved separately). */
export function StaffEditor({ staff, today }: { staff: StaffDetail; today: string }) {
  const t = useTranslations("dashboard.staff");

  return (
    <>
      <PageHeader title={staff.name} backHref="/staff" />
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-4">
          <Section title={t("profile")}>
            <StaffProfileForm staff={staff} />
          </Section>
          <Section title={t("photo")}>
            <ImageUpload
              currentUrl={staff.photoUrl}
              fallbackLetter={staff.name.charAt(0)}
              fields={{ staffId: staff.id }}
              upload={uploadStaffPhotoAction}
              remove={() => removeStaffPhotoAction({ staffId: staff.id })}
            />
          </Section>
          <Section title={t("services")} description={t("servicesHint")}>
            <StaffServicesForm staff={staff} />
          </Section>
        </div>
        <div className="flex flex-col gap-4">
          <Section title={t("hours")} description={t("hoursHint")}>
            <WorkingHoursEditor staffId={staff.id} hours={staff.hours} />
          </Section>
          <Section title={t("timeOff")} description={t("timeOffHint")}>
            <TimeOffSection staffId={staff.id} items={staff.timeOff} today={today} />
          </Section>
        </div>
      </div>
    </>
  );
}

function StaffServicesForm({ staff }: { staff: StaffDetail }) {
  const t = useTranslations("dashboard.staff");
  const { run, pending, error, success, reset } = useAction();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(staff.serviceIds));

  if (staff.allServices.length === 0) {
    return (
      <EmptyState>
        {t("noServices")}{" "}
        <Link href="/services/new" className="font-semibold underline underline-offset-2">
          {t("addService")}
        </Link>
      </EmptyState>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setStaffServicesAction({ staffId: staff.id, serviceIds: [...selected] }));
      }}
    >
      <ul className="flex flex-col">
        {staff.allServices.map((s) => (
          <li key={s.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={selected.has(s.id)}
                onChange={(e) => {
                  reset();
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(s.id);
                    else next.delete(s.id);
                    return next;
                  });
                }}
                className="size-5 shrink-0 accent-neutral-900"
              />
              <span className={s.active ? "" : "text-neutral-500"}>
                {s.name}
                {!s.active && ` (${t("inactiveService")})`}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <FormFooter pending={pending} error={error} success={success} />
    </form>
  );
}
