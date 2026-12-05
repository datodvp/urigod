import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";

export default async function LandingPage() {
  const t = await getTranslations("landing");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-3xl font-bold">{t("title")}</h1>
      <p className="text-neutral-600">{t("tagline")}</p>
      <LocaleSwitcher />
    </main>
  );
}
