import { getTranslations } from "next-intl/server";

export default async function ShopLoading() {
  const t = await getTranslations("booking");
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">{t("loading")}</span>
      <div className="h-7 w-2/3 animate-pulse rounded bg-neutral-100" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-neutral-100" />
      ))}
    </div>
  );
}
