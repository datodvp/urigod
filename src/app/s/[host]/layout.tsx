import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { resolveShopByHost } from "@/server/shops";

export async function generateMetadata({ params }: LayoutProps<"/s/[host]">): Promise<Metadata> {
  const shop = await resolveShopByHost(decodeURIComponent((await params).host));
  return shop ? { title: shop.name } : {};
}

export default async function ShopLayout({ children, params }: LayoutProps<"/s/[host]">) {
  const shop = await resolveShopByHost(decodeURIComponent((await params).host));
  if (!shop) notFound();
  const t = await getTranslations("shop");

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-neutral-200 p-4">
        {shop.logoUrl ? (
          // Logos are pre-resized WebP served from Storage; no paid optimisation.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shop.logoUrl}
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-full object-cover"
          />
        ) : (
          <div
            aria-hidden
            className="flex size-12 items-center justify-center rounded-full bg-neutral-900 text-lg font-semibold text-white"
          >
            {shop.name.charAt(0)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{shop.name}</h1>
          {shop.address && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="block truncate text-sm text-neutral-600 underline-offset-2 hover:underline"
              title={t("openInMaps")}
            >
              {shop.address}
            </a>
          )}
        </div>
        <LocaleSwitcher />
      </header>
      <main className="flex-1 p-4">{children}</main>
    </div>
  );
}
