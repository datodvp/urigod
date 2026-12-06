import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ManualBookingForm } from "@/components/dashboard/ManualBookingForm";
import {
  DEFAULT_TIMEZONE,
  isLocalDate,
  isLocalTime,
  localDateOf,
  localMinutesOf,
  minutesToTime,
} from "@/core/availability/time";
import { getManualBookingOptions } from "@/server/dashboard/calendar";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.manual");
  return { title: t("title") };
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Manual booking (walk-in / phone call). Prefill: ?date=YYYY-MM-DD&time=HH:mm&staff=<id>. */
export default async function NewBookingPage({
  searchParams,
}: PageProps<"/dashboard/bookings/new">) {
  const params = await searchParams;
  const options = await getManualBookingOptions();

  const now = new Date();
  const today = localDateOf(now, DEFAULT_TIMEZONE);
  const date = first(params.date);
  const time = first(params.time);
  const staff = first(params.staff);
  // Default time: the next quarter hour from now (latest 23:45).
  const nextQuarter = Math.min(Math.ceil(localMinutesOf(now, DEFAULT_TIMEZONE) / 15) * 15, 1425);

  return (
    <ManualBookingForm
      options={options}
      initial={{
        date: date && isLocalDate(date) ? date : today,
        time: time && isLocalTime(time) ? time : minutesToTime(nextQuarter),
        staffId: options.staff.find((s) => s.id === staff)?.id ?? options.staff[0]?.id ?? "",
      }}
    />
  );
}
