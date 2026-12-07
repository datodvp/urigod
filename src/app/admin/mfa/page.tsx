import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { adminSignOutAction } from "@/app/admin/actions/auth";
import { MfaForm } from "@/components/admin/MfaForm";
import { AuthScreen } from "@/components/dashboard/AuthScreen";
import { smallButton } from "@/components/dashboard/ui";
import { getAdminMfaState } from "@/server/admin/admin";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.mfa");
  return { title: t("metaTitle"), robots: { index: false } };
}

/**
 * Second sign-in step (admin.{root}/mfa), outside the (app) shell like /login.
 * Signed-in platform admin with an aal1 session: set up an authenticator
 * ("enroll") or enter its code ("challenge"). aal2 → "/", no admin → /login.
 */
export default async function AdminMfaPage() {
  const state = await getAdminMfaState();
  if (state === "done") redirect("/");
  if (!state) redirect("/login");

  const t = await getTranslations("admin.mfa");
  return (
    <AuthScreen
      brand={(await getTranslations("admin"))("title")}
      title={state === "enroll" ? t("enrollTitle") : t("challengeTitle")}
      subtitle={state === "enroll" ? t("enrollSubtitle") : t("challengeSubtitle")}
    >
      <MfaForm initialMode={state} />
      <form action={adminSignOutAction} className="flex justify-center">
        <button type="submit" className={smallButton}>
          {t("signOut")}
        </button>
      </form>
    </AuthScreen>
  );
}
