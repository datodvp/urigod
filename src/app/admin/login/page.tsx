import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { adminSignInAction } from "@/app/admin/actions/auth";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { LoginForm } from "@/components/dashboard/LoginForm";
import { getAdminMfaState } from "@/server/admin/admin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.login");
  return { title: t("metaTitle"), robots: { index: false } };
}

/**
 * Super admin sign-in (admin.{root}/login). Fully signed-in admins (aal2) go
 * to "/"; a password-only (aal1) admin session goes to the second step /mfa.
 * After a successful sign-in the form goes to /mfa as well.
 */
export default async function AdminLoginPage() {
  const mfa = await getAdminMfaState();
  if (mfa === "done") redirect("/");
  if (mfa) redirect("/mfa");
  const t = await getTranslations("admin.login");
  return (
    <AuthScreen
      brand={(await getTranslations("admin"))("title")}
      title={t("title")}
      subtitle={t("subtitle")}
    >
      <LoginForm signIn={adminSignInAction} errorNamespace="admin.errors" redirectTo="/mfa" />
    </AuthScreen>
  );
}
