import { NextResponse, type NextRequest } from "next/server";
import { classifyHost } from "@/lib/hosts";

/**
 * Host-based routing. Every page request is rewritten to an internal route
 * tree, so internal paths (/s/…, /dashboard/…) are never reachable directly:
 *
 *   {shop host}/path   → /s/{host}/path   (shop resolved + 404 in the layout)
 *   app.{root}/path    → /dashboard/path
 *   admin.{root}/path  → /admin/path
 *   {root}/path        → /landing/path
 *
 * No database access here: the proxy runs on every request, so the shop
 * lookup happens once in the /s/[host] layout instead.
 */
export function proxy(request: NextRequest) {
  const host = request.headers.get("host");
  const target = classifyHost(host, process.env.ROOT_DOMAIN ?? "localhost");
  const { pathname, search } = request.nextUrl;
  const path = pathname === "/" ? "" : pathname;

  let internal: string;
  switch (target.kind) {
    case "app":
      internal = `/dashboard${path}`;
      break;
    case "admin":
      internal = `/admin${path}`;
      break;
    case "landing":
      internal = `/landing${path}`;
      break;
    case "site":
      internal = `/s/${encodeURIComponent(host ?? "")}${path}`;
      break;
  }

  return NextResponse.rewrite(new URL(`${internal}${search}`, request.url));
}

export const config = {
  matcher: [
    // Everything except Next internals, API routes and static files.
    "/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)",
  ],
};
