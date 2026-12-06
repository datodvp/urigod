"use client";

import { PageHeader } from "./ui";

/** PageHeader for Server Component pages (title + back link only). */
export function PageTitle({ title, backHref }: { title: string; backHref?: string }) {
  return <PageHeader title={title} backHref={backHref} />;
}
