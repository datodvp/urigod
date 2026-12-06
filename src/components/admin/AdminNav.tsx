"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

/** Admin navigation (one section in v1: Shops, which includes /shops/*). */
export function AdminNav() {
  const t = useTranslations("admin.nav");
  const pathname = usePathname();
  const active = pathname === "/" || pathname.startsWith("/shops");
  return (
    <ul className="flex gap-1">
      <li>
        <Link
          href="/"
          aria-current={active ? "page" : undefined}
          className="flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 aria-[current=page]:bg-neutral-900 aria-[current=page]:text-white"
        >
          {t("shops")}
        </Link>
      </li>
    </ul>
  );
}
