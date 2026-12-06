import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { NavLinks } from "@/components/dashboard/NavLinks";
import { signOutAction } from "@/app/dashboard/actions/auth";
import { requireOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const { shop } = await requireOwner();
  const t = await getTranslations("dashboard");
  return { title: { template: `%s · ${shop.name}`, default: t("title") } };
}

function ShopMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return logoUrl ? (
    // Pre-resized WebP from Storage; no image optimisation needed.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl}
      alt=""
      width={36}
      height={36}
      className="size-9 shrink-0 rounded-full object-cover"
    />
  ) : (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 font-semibold text-white"
    >
      {name.charAt(0)}
    </span>
  );
}

const externalIcon = (
  <svg
    viewBox="0 0 24 24"
    className="size-5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden
  >
    <path
      d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const signOutIcon = (
  <svg
    viewBox="0 0 24 24"
    className="size-5 shrink-0"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden
  >
    <path
      d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 16l-4-4 4-4M6 12h10"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Dashboard shell for signed-in owners: shop header, navigation (bottom tab
 * bar on phones, sidebar from md), booking-site link, language, sign out.
 */
export default async function DashboardShell({ children }: LayoutProps<"/dashboard">) {
  const { shop } = await requireOwner();
  const t = await getTranslations("dashboard.shell");

  const inactiveBanner = shop.status === "inactive" && (
    <p
      role="status"
      className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      {t("inactiveBanner")}
    </p>
  );

  return (
    <div className="flex flex-1 flex-col md:flex-row">
      {/* Sidebar (md and up) */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col md:gap-6 md:border-r md:border-neutral-200 md:p-4">
        <div className="flex items-center gap-3">
          <ShopMark name={shop.name} logoUrl={shop.logoUrl} />
          <p className="min-w-0 flex-1 truncate font-semibold">{shop.name}</p>
        </div>
        <nav aria-label={t("navLabel")}>
          <NavLinks variant="side" />
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <a
            href={shop.siteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
          >
            {externalIcon}
            {t("openSite")}
          </a>
          <form action={signOutAction}>
            <button
              type="submit"
              className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
            >
              {signOutIcon}
              {t("signOut")}
            </button>
          </form>
          <div className="px-1">
            <LocaleSwitcher size="lg" />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header (phones) */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-neutral-200 bg-white pr-1 pl-3 md:hidden">
          <ShopMark name={shop.name} logoUrl={shop.logoUrl} />
          <p className="min-w-0 flex-1 truncate font-semibold">{shop.name}</p>
          <a
            href={shop.siteUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("openSite")}
            title={t("openSite")}
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-neutral-700 active:bg-neutral-100"
          >
            {externalIcon}
          </a>
          <LocaleSwitcher size="lg" />
          <form action={signOutAction}>
            <button
              type="submit"
              aria-label={t("signOut")}
              title={t("signOut")}
              className="flex size-11 items-center justify-center rounded-full text-neutral-700 active:bg-neutral-100"
            >
              {signOutIcon}
            </button>
          </form>
        </header>
        {inactiveBanner}
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 md:p-6 md:pb-8">{children}</main>
      </div>

      {/* Bottom tab bar (phones) */}
      <nav
        aria-label={t("navLabel")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <NavLinks variant="bottom" />
      </nav>
    </div>
  );
}
