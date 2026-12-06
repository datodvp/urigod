import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { signInAction } from "@/app/dashboard/actions/auth";
import { Alert } from "@/components/booking/ui";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { LoginForm } from "@/components/dashboard/LoginForm";
import { getOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.login");
  return { title: t("metaTitle") };
}

/**
 * Owner sign-in. Signed-in owners go straight to the calendar.
 * ?error=link_invalid: an invite / reset link was used, expired or malformed
 * (from /auth/confirm or /set-password).
 */
export default async function LoginPage({ searchParams }: PageProps<"/dashboard/login">) {
  if (await getOwner()) redirect("/");
  const { error } = await searchParams;
  const t = await getTranslations("dashboard.login");

  return (
    <AuthScreen title={t("title")} subtitle={t("subtitle")}>
      {error === "link_invalid" && <Alert tone="info">{t("linkInvalid")}</Alert>}
      <LoginForm signIn={signInAction} />
    </AuthScreen>
  );
}
