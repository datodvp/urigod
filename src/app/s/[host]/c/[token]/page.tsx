import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { CancelBooking } from "@/components/booking/CancelBooking";
import { getBookingByToken } from "@/server/cancel";
import { shopForPage } from "@/server/request";

const TZ = "Asia/Tbilisi";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cancel");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function CancelPage({ params }: PageProps<"/s/[host]/c/[token]">) {
  const { host, token } = await params;
  const shop = await shopForPage(host);

  const booking = await getBookingByToken(shop, token);
  if (!booking) notFound();

  const format = await getFormatter();
  const date = (iso: string) =>
    format.dateTime(new Date(iso), {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: TZ,
    });
  const time = (iso: string) =>
    format.dateTime(new Date(iso), {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: TZ,
    });

  return (
    <CancelBooking
      token={token}
      booking={booking}
      shopPhone={shop.phone}
      address={shop.address}
      display={{
        date: date(booking.startAt),
        time: time(booking.startAt),
        deadline: `${date(booking.cancelDeadline)} ${time(booking.cancelDeadline)}`,
      }}
    />
  );
}
