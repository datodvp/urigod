import type { Metadata } from "next";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { adminSignOutAction } from "@/app/admin/actions/auth";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { AdminNav } from "@/components/admin/AdminNav";
import { requirePlatformAdmin } from "@/server/admin/admin";
import { getJobHealth } from "@/server/heartbeat";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin");
  return {
    title: { template: `%s · ${t("title")}`, default: t("title") },
    robots: { index: false },
  };
}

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
 * Red banner when the reminder job heartbeat is stale (never ran, or older than
 * HEARTBEAT_STALE_MINUTES). A failing health query must never break the admin:
 * it is logged and the banner is skipped.
 */
async function StaleJobBanner() {
  let health;
  try {
    health = await getJobHealth(new Date());
  } catch (e) {
    console.error("[admin heartbeat banner] getJobHealth failed", e);
    return null;
  }
  if (!health.stale) return null;
  const t = await getTranslations("admin.heartbeat");
  const format = await getFormatter();
  const last = health.lastOkAt
    ? format.dateTime(new Date(health.lastOkAt), {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Asia/Tbilisi",
      })
    : t("never");
  return (
    <div role="alert" className="border-b border-red-300 bg-red-50">
      <p className="mx-auto w-full max-w-6xl px-4 py-3 text-sm font-medium text-red-800 md:px-6">
        {t("stale", { last })}
      </p>
    </div>
  );
}

/**
 * Super admin shell (admin.{root}): title, navigation, language, sign out.
 * Every page below is for platform admins only: requirePlatformAdmin()
 * redirects to /login or /mfa (the loaders check again themselves). Shows the
 * stale reminder job banner under the header.
 */
export default async function AdminShell({ children }: LayoutProps<"/admin">) {
  const admin = await requirePlatformAdmin();
  const t = await getTranslations("admin");

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 md:px-6">
          <Link href="/" className="flex min-h-11 items-center text-lg font-bold tracking-tight">
            {t("title")}
          </Link>
          <nav aria-label={t("nav.label")} className="order-last w-full md:order-none md:w-auto">
            <AdminNav />
          </nav>
          <div className="ml-auto flex items-center gap-1">
            {admin.email && (
              <span className="hidden max-w-56 truncate text-sm text-neutral-600 lg:block">
                {admin.email}
              </span>
            )}
            <LocaleSwitcher size="lg" />
            <form action={adminSignOutAction}>
              <button
                type="submit"
                aria-label={t("signOut")}
                title={t("signOut")}
                className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
              >
                {signOutIcon}
                <span className="hidden sm:inline">{t("signOut")}</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <StaleJobBanner />
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-12 md:p-6">{children}</main>
    </div>
  );
}
