import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { adminSignInAction } from "@/app/admin/actions/auth";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { LoginForm } from "@/components/dashboard/LoginForm";
import { getPlatformAdmin } from "@/server/admin/admin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.login");
  return { title: t("metaTitle"), robots: { index: false } };
}

/** Super admin sign-in (admin.{root}/login). Signed-in admins go to "/". */
export default async function AdminLoginPage() {
  if (await getPlatformAdmin()) redirect("/");
  const t = await getTranslations("admin.login");
  return (
    <AuthScreen
      brand={(await getTranslations("admin"))("title")}
      title={t("title")}
      subtitle={t("subtitle")}
    >
      <LoginForm signIn={adminSignInAction} errorNamespace="admin.errors" />
    </AuthScreen>
  );
}
