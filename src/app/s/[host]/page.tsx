import { BookingFlow } from "@/components/booking/BookingFlow";
import { getBookingOptions } from "@/server/booking-options";
import { getCurrentCustomer } from "@/server/customer-session";
import { shopForPage } from "@/server/request";

export default async function ShopPage({ params }: PageProps<"/s/[host]">) {
  const shop = await shopForPage((await params).host);

  const [options, customer] = await Promise.all([
    getBookingOptions(shop),
    getCurrentCustomer(shop.id),
  ]);

  return <BookingFlow options={options} customer={customer} address={shop.address} />;
}
