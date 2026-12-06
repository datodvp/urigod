import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { LoginForm } from "@/components/dashboard/LoginForm";
import { getOwner } from "@/server/dashboard/owner";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard.login");
  return { title: t("metaTitle") };
}

/** Owner sign-in. Signed-in owners go straight to the calendar. */
export default async function LoginPage() {
  if (await getOwner()) redirect("/");
  const t = await getTranslations("dashboard.login");

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between p-3">
        <span className="px-1 text-lg font-bold tracking-tight">Urigod</span>
        <LocaleSwitcher size="lg" />
      </header>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-4 pb-16">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="mt-1 text-neutral-600">{t("subtitle")}</p>
        </div>
        <LoginForm />
      </main>
    </div>
  );
}
