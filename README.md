# Urigod

White-label online booking for barbershops and beauty salons in Georgia.
One Next.js app and one Supabase database serve every shop. Each shop has its own domain.

| Host                                   | Serves                             |
| -------------------------------------- | ---------------------------------- |
| `{slug}.urigod.ge` / shop's own domain | Shop booking page                  |
| `app.urigod.ge`                        | Shop owner dashboard (Milestone 4) |
| `admin.urigod.ge`                      | Super admin (Milestone 6)          |
| `urigod.ge`                            | Placeholder landing page           |

**Documentation:** start at [docs/README.md](docs/README.md) (architecture, data model, availability
engine, features, security, decisions, roadmap). AI sessions also read [CLAUDE.md](CLAUDE.md).

## Stack

Next.js 16 (App Router, TypeScript strict, Tailwind) · Supabase (Postgres, Auth, RLS, Storage, pg_cron)
· Zod · next-intl (Georgian default, English) · Vitest · ESLint + Prettier. Hosted on Vercel.

## Project layout

```
src/
  core/availability/   Pure business logic (no Next.js, no DB). Unit tested.
  server/              Thin server layer: env, Supabase clients, data loading, booking writes
  lib/                 Shared pure helpers (host routing, settings schema)
  app/
    s/[host]/          Shop booking site  (proxy rewrites shop hosts here)
    dashboard/         app.* host
    admin/             admin.* host
    landing/           root domain
  i18n/                next-intl config (locale from cookie → shop default → ka)
  proxy.ts             Host-based routing (Next 16's name for middleware)
messages/              ka.json, en.json
supabase/
  migrations/          Schema, RLS, create_booking() function
  seed.sql             "Demo Barbershop": 3 staff, 4 services, hours, sample bookings
scripts/race-test.ts   Proves double booking is impossible under concurrency
```

ESLint enforces that `src/core` never imports Next.js, React, Supabase or the server layer. That
keeps the core ready to move to a separate backend later.

## Local setup (Windows)

Prerequisites: Node 20.9+ and **Docker Desktop** (WSL 2 backend). Docker runs the local Supabase stack.

```powershell
npm install
npm run db:start          # starts local Supabase in Docker (first run downloads images)
npx supabase status       # prints the URL + publishable/secret keys
copy .env.example .env.local   # then paste the keys, generate OTP_SECRET, set CRON_SECRET (commands in the file)
npm run db:reset          # applies migrations + seed
npm run dev
```

Open in Chrome or Edge (`*.localhost` resolves to your machine without editing the hosts file):

- http://demo.localhost:3000: Demo Barbershop booking page. In development, SMS codes are printed
  to the `npm run dev` console as `[SMS to +995…]` instead of being sent
- http://app.localhost:3000: shop owner dashboard (local login `owner@demo.test` / `demo-owner-pass`, seed data only)
- http://admin.localhost:3000: super admin (local seed login in docs/features/super-admin.md)
- http://localhost:3000: landing page
- http://nope.localhost:3000: unknown shop (404)
- Supabase Studio: http://127.0.0.1:54323

## Scripts

| Command                                     | What it does                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                               | Dev server                                                                                |
| `npm test`                                  | Unit tests (availability engine, time helpers, host routing)                              |
| `npm run test:race`                         | Fires 8 parallel bookings for one slot against the local DB; expects exactly 1 to succeed |
| `npm run typecheck`                         | Route type generation + `tsc`                                                             |
| `npm run lint` / `format`                   | ESLint / Prettier                                                                         |
| `npm run db:start` / `db:stop` / `db:reset` | Local Supabase lifecycle                                                                  |
| `npm run db:types`                          | Generate TypeScript types from the local DB schema                                        |

## Key design decisions

**Availability engine** (`src/core/availability`). `computeAvailability(data, query, now)` is one
pure function behind all three booking paths. A booking is a (staff, service, start) triple. The
function returns every service, staff member, date and time slot that still has a feasible triple
matching the filters, so the customer can never reach a dead end. Before a service is picked,
"some service fits" is the same as "the shortest service fits", which covers path 3.
`server/availability.ts#getAvailability({ shopId, serviceId?, staffId?, date?, time? })` loads the
data and calls it.

- Times are stored in UTC and calculated in `Asia/Tbilisi`.
- Slots sit on the shop's step (15 or 30 minutes) counted from local midnight.
- Bookable days run from today through today + `max_days_ahead - 1`.
- Working ranges that touch are merged, so a booking may span 12:00 when one range ends there and
  the next starts there.

**Double-booking protection** (three layers):

1. The server re-checks the slot with the engine against fresh data (`checkSlot`).
2. `public.create_booking()` takes a per-staff advisory lock in the same transaction. It then
   re-checks notice, window, slot grid, working hours, time off and overlap (including the
   buffer), and inserts with price and duration snapshots.
3. The `bookings_no_overlap` exclusion constraint (btree_gist) rejects any overlapping
   non-cancelled bookings for one staff member, whatever the code path.

For "any professional", staff are ranked by fewest bookings that day, with ties broken by sort
order. If a parallel request takes the first choice, the next one is tried.

**Manual bookings** (owner, dashboard) skip working-hours and notice rules on purpose, for example
when staying late for a regular. They can never overlap another booking.

**Access control.** The public booking pages never touch the database with the anon key. The
server uses the service-role key, always scoped to the shop it resolved from the request host. Shop
owners use their own session, and RLS limits them to their shop's rows. Column grants stop owners
changing `slug`, `custom_domain` or `status`. OTP codes, device sessions and rate limits are
service-role only.

**Data model changes from the brief**

- `shop_id` is also stored on `staff_services`, `working_hours` and `time_off`. RLS stays simple,
  and composite foreign keys keep rows inside one shop.
- `bookings` adds `price_gel`, `duration_min`, `customer_name` and `customer_phone` snapshots (which
  also cover walk-ins), and `cancelled_at`.
- New tables:
  - `platform_admins`: super admin users.
  - `customer_sessions`: hashed 180-day device tokens.
  - `rate_limits`: Postgres fixed-window counters, used through `rate_limit_hit()`, so no Redis is
    needed.
- `otp_codes.consumed_at` stops a code being used twice.
- Weekday is `0 = Sunday … 6 = Saturday`, the same as JS `getDay()` and Postgres `dow`.

**Cache Components** (Next 16) is turned off. Every page depends on the request host and locale
cookie, so classic dynamic rendering is simpler.

## Milestone status

- [x] 1. Foundation: schema, RLS, seed, host routing, i18n, env, README
- [x] 2. Availability engine: pure logic, unit tests, exclusion constraint, transactional booking
- [x] 3. Customer booking page: three booking paths, "any professional", SMS code verification,
      180-day device sessions (per shop), confirmation, cancel link `/c/{token}`, SMS cost and abuse limits
- [x] 4. Shop dashboard: owner login, day/week calendar per staff, manual bookings, booking
      actions, services, staff, working hours, time off, settings with logo upload
- [x] 5. Reminders: one Latin GSM-7 reminder SMS per booking with the cancel link (pg_cron → pg_net →
      `/api/cron/reminders`, at-most-once, daily caps), nightly cleanup of OTP codes, rate limits and sessions
- [x] 6. Super admin and domains: admin login, shops overview, create shop + owner invite links (no
      email), status, owner access links, custom domains through the Vercel API (local simulation in
      development); live Vercel test pending the first deployment
- [x] 7. Pilot polish: admin two-step login (TOTP), owner password change, availability rate
      limit, reminder heartbeat + `/api/health`, security headers, cancel-link 404, 360px summary bar;
      production checklist in docs/deployment.md (real SMS provider still to add)
