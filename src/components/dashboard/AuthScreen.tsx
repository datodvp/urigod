import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";

/**
 * Centered single-card screen for the signed-out pages (dashboard /login,
 * /auth/confirm, /set-password and the admin /login): brand + language switch
 * on top, title, optional subtitle, then the content.
 */
export function AuthScreen({
  brand = "Urigod",
  title,
  subtitle,
  children,
}: {
  brand?: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between p-3">
        <span className="px-1 text-lg font-bold tracking-tight">{brand}</span>
        <LocaleSwitcher size="lg" />
      </header>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-4 pb-16">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          {subtitle && <p className="mt-1 text-neutral-600">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
