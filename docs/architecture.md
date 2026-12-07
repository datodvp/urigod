# Architecture

## One app, many shops

There is one Next.js 16 app (App Router, React 19, Tailwind 4, TypeScript strict), deployed once
(Vercel), backed by one Supabase project (Postgres 17, Auth, Storage, pg_cron + pg_net for scheduled jobs). Every shop is
a row in `public.shops`. A shop is reached by host:

| Host                                                                       | Target                             | Internal route |
| -------------------------------------------------------------------------- | ---------------------------------- | -------------- |
| `{slug}.{ROOT_DOMAIN}` (e.g. `madmen.urigod.ge`, locally `demo.localhost`) | that shop's booking site           | `/s/[host]/…`  |
| a custom domain (e.g. `madmen.ge`, `www.` stripped)                        | that shop's booking site           | `/s/[host]/…`  |
| `app.{ROOT_DOMAIN}`                                                        | shop owner dashboard (Milestone 4) | `/dashboard/…` |
| `admin.{ROOT_DOMAIN}`                                                      | super admin                        | `/admin/…`     |
| `{ROOT_DOMAIN}`, `www.{ROOT_DOMAIN}`                                       | placeholder landing page           | `/landing/…`   |

`ROOT_DOMAIN` is an env var: `localhost` locally, `urigod.ge` in production.

### Request flow

1. **`src/proxy.ts`** (Next 16's name for middleware) runs on every page request except
   `api/`, `_next/*` and static files. It calls `classifyHost()` from `src/lib/hosts.ts` and
   **rewrites** the URL into the internal tree. On shop and landing hosts it does no database or
   auth access. On the **app and admin hosts only**, when an `sb-*-auth-token` cookie is present, it
   refreshes the Supabase session (`createServerClient` + `auth.getClaims()`), writes the new
   cookies into the request (so Server Components see them) and onto the rewrite response. This is
   needed because Server Components can't set cookies. It is not an auth check (see 4).
2. **`src/app/s/[host]/layout.tsx`** (and the shop pages: the booking page in the `(book)` route
   group with its own `loading.tsx`, `c/[token]` outside it; no `loading.tsx` may cover
   `/c/[token]`, or an invalid token streams a 200 before `notFound()`) call `shopForPage(params.host)` from
   `src/server/request.ts`. That function:
   - resolves the shop from the **real Host header**, using `resolveShopByHost` in
     `src/server/shops.ts` (React `cache`, one query per request; only `status = 'active'`
     shops);
   - checks with `routeHostMatches()` that the `[host]` route param equals the Host header, so
     internal paths requested directly can't impersonate another shop;
   - calls `notFound()` otherwise. Unknown or inactive shop → 404 page (`src/app/not-found.tsx`).
3. **Server Actions** (`src/app/s/[host]/actions.ts`) call `requestContext()`, which resolves
   the shop from the Host header and the client IP from proxy headers. **The client never sends a
   shop id.**
4. **Dashboard (`app.` host → `/dashboard/…`)**: pages call `requireOwner()` and the page loaders
   in `src/server/dashboard/`; Server Actions in `src/app/dashboard/actions/*.ts` are thin wrappers
   around `src/server/dashboard/*` mutations, each run through `ownerAction()` (owner check → Zod →
   run → log + `"unknown"` on unexpected errors → `revalidatePath("/dashboard", "layout")`). The
   shop comes from the owner's `shop_members` row, never from the client. Contract:
   `src/lib/dashboard-contract.ts`; details: `docs/features/shop-dashboard.md`.
5. **Super admin (`admin.` host → `/admin/…`)**: pages call `requirePlatformAdmin()` and the
   loaders in `src/server/admin/`; Server Actions in `src/app/admin/actions/*.ts` run through
   `adminAction()` (admin host + verified JWT + `platform_admins` row → Zod → run → log +
   `"unknown"` → `revalidatePath("/admin", "layout")`). After that check the admin layer uses
   `adminDb()` across shops (D-30) and looks up every shop / owner id from the client first.
   Custom domains go through the `DomainProvider` interface (`src/server/domains/`: Vercel REST
   API in production, a local simulation in development). Contract: `src/lib/admin-contract.ts`;
   details: `docs/features/super-admin.md`.
6. **Route handlers (`src/app/api/…`)** are reached on any host (the proxy matcher skips
   `api/`), so they must authenticate themselves (or reveal nothing). There are two:
   `POST /api/cron/reminders` (bearer `CRON_SECRET`, called by pg_cron via pg_net every 5 min;
   see `docs/features/reminders.md`; after the reminders the same tick re-checks up to 3 stale
   custom domains, `refreshStaleDomains`, docs/features/super-admin.md; a successful run records
   the heartbeat in `public.job_heartbeats`), and `GET /api/health` (no auth, `no-store`; 200
   `{"ok":true}` / 503 `{"ok":false}` from the reminder heartbeat, nothing else; for an external
   uptime monitor; `src/app/api/health/route.ts`). Everything user-facing
   uses pages and Server Actions (the invite-link confirm step is a page + `confirmLinkAction`).

## Layers (enforced by convention and ESLint)

```
src/core/      Pure business logic. No Next/React/Supabase/I/O; `now` is passed in.
               availability/  the slot engine (see availability-engine.md)
               reminders/     text.ts (reminder SMS text: Latin transliteration, GSM-7, ≤ 160)
               booking/       cancel-policy.ts (can a booking still be cancelled?),
                              status.ts (owner status transitions)
               schedule/      calendar dates (weeks start Monday), working-hours expansion
                              and overlap check
src/server/    Server-only layer (every file starts with `import "server-only"`):
               env, Supabase clients, data loading, DB writes, OTP, sessions, rate limits, SMS.
               dashboard/     owner auth, page loaders, mutations, upload checks (Milestone 4),
                              site-url.ts (shopSiteUrl, dashboardAppUrl), password.ts (links)
               admin/         super admin auth, loaders, shops, owners/invite links, domains (M6)
               domains/       DomainProvider: vercel.ts (REST via fetch), local.ts (simulation)
src/lib/       Pure helpers usable on client and server: hosts.ts, phone.ts, shop-settings.ts,
               slug.ts (reserved slugs), domain.ts (custom domain normalization, DNS records),
               booking-contract.ts, dashboard-contract.ts, admin-contract.ts (types shared by
               Server Actions and client components).
src/app/       Routes. Thin: pages load via src/server, client components call Server Actions.
src/components/ UI components (booking/ = customer flow; LocaleSwitcher).
src/i18n/      next-intl config. messages/ka.json, messages/en.json hold all UI text.
supabase/      migrations/ (SQL, applied in filename order), seed.sql, config.jsonc.
scripts/       race-test.ts (concurrency proof for double booking).
```

The ESLint rule in `eslint.config.mjs` blocks `src/core` from importing next, react, @supabase
or the outer layers. The goal (from the brief) is that business logic can move to a separate
backend later.

### Supabase clients (`src/server/db/`)

- `adminDb()` (`admin.ts`): service-role key, **bypasses RLS**. Used for public booking pages and
  server-side writes. **Every query must be filtered by a shop id the server resolved itself.**
  The super admin layer is the one cross-shop user: it runs only after `getPlatformAdmin()`, and
  shop ids from the client are looked up before use. It also uses `adminDb().auth.admin`
  (`generateLink`, `getUserById`) for owner invites.
- `userDb()` (`server.ts`): `@supabase/ssr` client acting as the signed-in owner; RLS applies. Used
  by every dashboard loader and mutation, always **also** filtered by the owner's shop id. In
  Server Components its cookie writes are dropped (the proxy refreshes first); in Server Actions
  they are written (sign-in / sign-out).
- Storage (logos, staff photos) is written with `adminDb().storage` only, at paths the server
  builds under the owner's `{shop_id}/` (bucket `media`, see security.md).
- `database.types.ts` is generated by `npm run db:types`. It isn't wired into the clients yet
  (queries are mapped by hand in each module).

### Environment (`src/server/env.ts`)

Zod-validated on first use: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SECRET_KEY`, `ROOT_DOMAIN`, `OTP_SECRET` (at least 32 chars), and optional
`SMS_PROVIDER`, `CRON_SECRET` (bearer of `/api/cron/reminders`; the schema accepts any string so a typo can't
break the site, and the route answers 503 when it is unset, shorter than 32 chars, or the local value
in production) and `APP_PORT` (development only, default 3000, garbage → 3000: port used in shop
links built without a request, i.e. reminder cancel links, and the fallback port of the dashboard URL in
invite links), plus `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` (custom domains; blank =
unset; without token + project the domain actions answer `provider_unavailable` in production and
use the local simulation in development, `src/server/domains/index.ts`) and `PLATFORM_DOMAINS`
(comma-separated extra domains no shop may use as a custom domain; garbage → empty list). Rule: optional feature variables must
not fail the schema; the feature checks them itself. `SUPABASE_DB_URL` is only used by scripts. Template: `.env.example`. The local
values live in `.env.local`, which is gitignored.

## Rendering and caching

- **Cache Components is OFF** (`next.config.ts`). Every page depends on Host + locale cookie, so
  pages are dynamic (`ƒ` in the build output). Don't add `"use cache"` without revisiting this.
- In this Next version `params` / `searchParams` are Promises, and `cookies()` / `headers()` are
  async. Global `PageProps<"/route">` / `LayoutProps<…>` types come from `next typegen`
  (`npm run typecheck` runs it).
- Client components get data through Server Actions (`"use server"`), not route handlers. The
  cron route sets `dynamic = "force-dynamic"`, `runtime = "nodejs"`, `maxDuration = 60`; the
  health route `force-dynamic` + `nodejs`.
- **Security headers** come from `headers()` in `next.config.ts` for every path (`/:path*`, applied
  to the incoming path before the proxy's host rewrite, so every host gets them):
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and in
  production only `Strict-Transport-Security: max-age=31536000` (no `includeSubDomains`, no
  `preload`: shop custom domains belong to the shops). No CSP yet (docs/security.md, open items).

## Internationalization

- next-intl **without locale in the URL**, which keeps shop domains clean. Configured in
  `src/i18n/request.ts`. The locale is chosen in this order:
  1. the `locale` cookie (set by `setLocale` in `src/i18n/actions.ts` via `LocaleSwitcher`);
  2. the shop's `settings.default_locale` (on booking sites);
  3. `ka`.
- All UI strings live in `messages/ka.json` and `messages/en.json`. Never hard-code text.
- Formatting uses the time zone `Asia/Tbilisi`. Some browsers lack Georgian Intl data, so the
  booking UI has fallback date strings (`booking.fallbackWeekdays` / `fallbackMonths` /
  `fallbackDate`), and the cancel page formats dates on the server to avoid hydration mismatches.
- Font: Noto Sans Georgian (`src/app/layout.tsx`).

## Time

- Instants are stored and passed as UTC (`timestamptz`, ISO strings, `Date`).
- Local wall-clock values are strings: `LocalDate` = `"YYYY-MM-DD"`, `LocalTime` = `"HH:mm"`, in
  `Asia/Tbilisi`. They are converted only at the edges with the helpers in
  `src/core/availability/time.ts` (`localToUtcMs`, `localDateOf`, `localMinutesOf`,
  `bookingWindow`, …), which are built on `@date-fns/tz`.
- Weekday convention everywhere: 0 = Sunday … 6 = Saturday (JS `getDay`, Postgres `dow`).

## Testing

- Vitest: `src/**/*.test.ts` (`vitest.config.mts`). `server-only` is aliased to an empty module
  so `src/server` helpers can be unit tested. Pure logic (engine, rate-limit rules, phone, OTP
  code, tokens, hosts) is tested directly. There are no DB integration tests in Vitest.
- `scripts/race-test.ts` (`npm run test:race`) proves double booking can't happen against the real
  local DB.
- UI is verified manually in the browser at 360×740 (the mobile-ui agent does this).

## Project subagents (`.claude/agents/`)

| Agent               | Scope                                                          |
| ------------------- | -------------------------------------------------------------- |
| `db-engineer`       | migrations, RLS, SQL functions, seed                           |
| `booking-logic`     | `src/core`, `src/server`, Server Actions; tests first          |
| `mobile-ui`         | screens, components, copy; verifies at 360px in both languages |
| `security-reviewer` | read-only review before commits (Opus)                         |

Typical milestone flow: write the contract, then backend agents in parallel, then UI, then
security review, then fixes, then verify and commit.
