import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { adminDb } from "@/server/db/admin";
import { resolveShopByHost } from "@/server/shops";

/** Placeholder until the booking flow lands in Milestone 3. */
export default async function ShopPage({ params }: PageProps<"/s/[host]">) {
  const shop = await resolveShopByHost(decodeURIComponent((await params).host));
  if (!shop) notFound();
  const t = await getTranslations("shop");

  const { data: services, error } = await adminDb()
    .from("services")
    .select("id, name, price_gel, duration_min")
    .eq("shop_id", shop.id)
    .eq("active", true)
    .order("sort_order");
  if (error) throw error;

  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-neutral-500 uppercase">{t("services")}</h2>
      <ul className="divide-y divide-neutral-200">
        {services.map((s) => (
          <li key={s.id} className="flex items-center justify-between py-3">
            <span>{s.name}</span>
            <span className="text-sm text-neutral-600">
              {t("minutes", { count: s.duration_min })} · {Number(s.price_gel)} ₾
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm text-neutral-500">{t("bookingSoon")}</p>
    </section>
  );
}
