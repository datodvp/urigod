import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { SetPasswordForm } from "@/components/dashboard/SetPasswordForm";
import { getOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.setPassword");
  return { title: t("metaTitle"), robots: { index: false } };
}

/*
 * app.{root}/set-password: reached after /auth/confirm signed the owner in
 * (invite or reset link). Outside the (app) group so the shell isn't shown;
 * without a signed-in owner the link was not used (or the session ended) →
 * /login?error=link_invalid.
 */
export default async function SetPasswordPage() {
  const owner = await getOwner();
  if (!owner) redirect("/login?error=link_invalid");
  const t = await getTranslations("dashboard.setPassword");

  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle", { shop: owner.shop.name })}>
      <SetPasswordForm />
    </AuthScreen>
  );
}
