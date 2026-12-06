import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { ConfirmLinkForm } from "@/components/dashboard/ConfirmLinkForm";
import { readConfirmLink } from "@/server/dashboard/password";

/*
 * app.{root}/auth/confirm?token_hash=…&type=invite|recovery (the proxy
 * rewrites it to /dashboard/auth/confirm). One-time link made by the super
 * admin (D-29). This GET does NOT verify the token (D-32): chat-app link
 * previews and mail scanners fetch links, and would use it up. It only checks
 * the query and shows a "Continue" button; the POST (confirmLinkAction)
 * verifies, signs in and redirects to /set-password.
 * Lives outside the (app) group, so requireOwner() doesn't run here.
 * Dynamic (reads searchParams) → Next sends Cache-Control: private, no-store.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.confirmLink");
  // The URL holds the token: never send it as a Referer; never index.
  return { title: t("metaTitle"), referrer: "no-referrer", robots: { index: false } };
}

export default async function ConfirmLinkPage({
  searchParams,
}: PageProps<"/dashboard/auth/confirm">) {
  const sp = await searchParams;
  const link = readConfirmLink({
    get: (name: string) => {
      const v = sp[name];
      return Array.isArray(v) ? undefined : v;
    },
  });
  if (!link) redirect("/login?error=link_invalid");

  const t = await getTranslations("dashboard.confirmLink");
  const invite = link.type === "invite";
  return (
    <AuthScreen
      title={invite ? t("inviteTitle") : t("recoveryTitle")}
      subtitle={invite ? t("inviteText") : t("recoveryText")}
    >
      <ConfirmLinkForm tokenHash={link.token_hash} type={link.type} />
    </AuthScreen>
  );
}
