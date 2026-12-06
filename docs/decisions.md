# Decision log

Newest last. Each entry gives the context, the decision, and the consequences. Add an entry for
every decision with trade-offs or any deviation from the brief. If a decision is reversed, mark it
**Superseded by D-n**; don't delete it.

### D-1 Project lives in its own repo with local Supabase in Docker (M1)

- **Context:** The user wanted the project out of the portfolio repo and asked for whatever is
  most professional for the database.
- **Decision:** A standalone repo at `Documents/Development/Urigod`. The Supabase CLI runs the full
  local stack in Docker Desktop (WSL 2). Schema changes are SQL migrations only.
- **Consequences:** Docker must be running for DB work. The schema is reproducible with
  `npm run db:reset`.

### D-2 Host-based multi-tenancy with internal rewrites (M1)

- **Decision:** `src/proxy.ts` rewrites by host to `/s/[host]`, `/dashboard`, `/admin` or
  `/landing`. The shop is resolved from the Host header on the server, never from client input.
- **Why:** Custom domains need host routing anyway, and it keeps shop URLs clean.
- **Consequences:** Every page is dynamic. `routeHostMatches` blocks direct `/s/other-host` access.

### D-3 Locale is not in the URL (M1)

- **Decision:** next-intl without `[locale]` segments. The locale comes from the `locale` cookie,
  then the shop's `default_locale`, then `ka`.
- **Why:** Shop domains stay short (`madmen.ge`, not `madmen.ge/ka`), and the brief makes Georgian
  the default.
- **Trade-off:** There are no separate URLs per language for SEO. That's acceptable for a booking
  page.

### D-4 Cache Components off (M1)

- **Decision:** `cacheComponents` is not enabled in `next.config.ts`.
- **Why:** Every page depends on Host + cookie. Classic dynamic rendering is simpler and avoids
  Suspense/`"use cache"` boundaries everywhere.

### D-5 Public pages use the service-role client, anon has no grants (M1)

- **Decision:** The anon role has no table or function grants at all. Public reads and writes go
  through server code with `adminDb()`, always scoped by the resolved shop id. RLS protects the
  owner (authenticated) path.
- **Why:** Public RLS policies for "anyone can read this shop's staff" would leak across shops if
  a filter were missing. With no anon grants, the browser can't query the DB at all.
- **Consequence:** Server code **must** filter by `shop_id` in every query.

### D-6 `shop_id` denormalized onto child tables with composite FKs (M1)

- **Deviation from the brief's schema:** `staff_services`, `working_hours` and `time_off` carry
  `shop_id`, and the FKs are `(staff_id, shop_id) → staff(id, shop_id)`.
- **Why:** Simple, fast RLS (`has_shop_access(shop_id)`) and a DB guarantee that rows never cross
  shops.

### D-7 Booking snapshots and extra tables (M1)

- **Deviation:**
  - `bookings` stores `price_gel`, `duration_min`, `customer_name`, `customer_phone` and
    `cancelled_at`;
  - new tables `platform_admins`, `customer_sessions`, `rate_limits`;
  - `otp_codes.consumed_at`.
- **Why:** Price and service edits must not rewrite history. Walk-ins have no customer row.
  Postgres-based rate limits avoid a paid Redis.

### D-8 One pure availability function for all booking paths (M2)

- **Decision:** `computeAvailability` projects feasible (staff, service, start) triples. See
  availability-engine.md.
- **Why:** There's one source of truth, no dead ends, and it's testable without a DB.
- **Consequence:** Rules exist twice (engine for UX, SQL for authority) and must be kept in sync.

### D-9 Writes only through `create_booking()` with advisory locks + exclusion constraint (M2)

- **Decision:** A SECURITY DEFINER RPC with a per-staff `pg_advisory_xact_lock`, re-checks, and
  the `bookings_no_overlap` EXCLUDE constraint as the last guard. Owners have no INSERT grant.
- **Why:** Correct under concurrency (race test), and it stays correct for any future code path.

### D-10 Manual bookings skip working hours and notice, but never overlap (M2)

- **Why:** Owners sometimes stay late or squeeze in a regular. Overlap is still impossible.

### D-11 "Any professional" = fewest bookings that day, ties by sort order, fallback on race (M2/M3)

- **Why:** It spreads the work fairly and is predictable. If the pick loses a race, up to 3
  candidates are tried before reporting `slot_taken`.

### D-12 Customers are global by phone; device sessions are per shop (M3)

- **Decision:** One `customers` row per phone across shops. `customer_sessions.shop_id` binds a
  180-day device session to the shop it was created on.
- **Why:** Shared customer identity keeps data small. Shop-bound sessions mean a malicious shop
  domain can't reuse another shop's session (security review finding).
- **Consequence:** A customer verifies once per shop per device.

### D-13 4-digit OTP, 5 min, 5 attempts, HMAC-hashed (M3)

- **Why:** 4 digits is common for SMS in Georgia and quick to type. Brute force is bounded by the
  5 attempts per code plus the verify limits (IP 30/h, phone 15/day).

### D-14 No confirmation SMS; cancel link shown on screen (M3)

- **Why:** The brief's SMS cost rule. The single reminder SMS (Milestone 5) will carry the cancel
  link.

### D-15 Cap of 3 upcoming online bookings per customer per shop (M3)

- **Why:** It stops one verified phone from hoarding slots. Manual bookings by the owner don't
  count and aren't capped.

### D-16 Production SMS check lives in `createSmsProvider`, not in env validation (M3)

- **Why:** An env refine made every production request fail when no SMS provider was set. Now only
  code sending fails (`sms_failed`). The rest of the site works.

### D-17 Rate-limit rules ordered cheapest/shared first (M3)

- **Why:** Checking stops at the first blocked rule, so an attacker hitting the global, shop or IP
  caps can't exhaust a victim's per-phone quota.

### D-18 Owner login with email + password, not magic link (M4)

- **Context:** The brief allows "password or magic link".
- **Decision:** Email + password through Supabase Auth. Signup stays disabled. Owners are created by
  the super admin (Milestone 6); locally the seed creates `owner@demo.test`.
- **Why:** Magic links and password resets need reliable email delivery. Supabase's built-in
  mailer is only for testing, so production needs an SMTP service, which is a new external
  service the user must choose. Passwords work without one.
- **Consequence:** There's no "forgot password" yet. Add it together with the owner invite email
  (Milestone 6) once an email provider is chosen.

### D-19 Images resized in the browser, uploaded through the server (M4)

- **Decision:** The dashboard resizes logos and staff photos to max 256×256 WebP with a canvas
  before upload. The server checks type, size and WebP header and stores the file in the public
  Storage bucket `media` with the service role.
- **Why:** The brief asks for 256px WebP without paid image optimization. Browser resizing needs no
  dependency (no `sharp`). Uploading via the server means no Storage write policies for clients.

### D-20 Working ranges of one staff member may not overlap or touch (M4)

- **Decision:** DB exclusion constraint `working_hours_no_overlap` (inclusive ranges, per staff and
  weekday). The dashboard asks for 10–20 instead of 10–14 + 14–20.
- **Why:** It removes the mismatch where the engine merged touching ranges but `create_booking()`
  required a booking to fit inside one row (see availability-engine.md).

### D-21 Dashboard weeks start on Monday (M4)

- **Why:** Georgian calendar convention. Weekday numbers in data stay 0 = Sunday.

### D-22 Owner session refreshed in the proxy, verified in pages and actions (M4)

- **Decision:** `src/proxy.ts` refreshes the Supabase session (`auth.getClaims()`) on the app and
  admin hosts only, and only when an auth cookie exists. Authorization happens in
  `getOwner()` / `requireOwner()` (verified JWT + `shop_members`), never in the proxy.
- **Why:** Server Components can't write cookies, so an expired access token must be refreshed
  before rendering. Keeping it off shop hosts keeps the public booking site free of auth and DB
  calls in the proxy. Next's docs warn against using the proxy as the auth layer.
- **Trade-off:** one extra Auth round trip on app-host requests whose access token has expired
  (about once an hour per owner).

### D-23 Manual bookings skip the engine pre-check (M4)

- **Decision:** `createManualBooking` calls `create_booking(..., p_source => 'manual')` directly,
  without `checkSlot` first.
- **Why:** The engine encodes the online rules (working hours, notice, grid, buffer), none of which
  apply to manual bookings. The only rule left, "no overlap", is checked in SQL under the per-staff
  lock and by `bookings_no_overlap`, so a TS pre-check would add a query without adding safety.

### D-24 Database CHECKs bind owners, not just TypeScript (M4 security review)

- **Context:** An owner's Supabase session cookie isn't httpOnly, and the publishable key is
  public, so an owner can call PostgREST and RPCs directly and skip every TypeScript check.
- **Decision:** Rules that protect other shops or SMS cost live in the database
  (`20261207000002_dashboard_hardening.sql`):
  - owner calls to `create_booking` can't pass a customer id;
  - manual bookings must start within −1 day … +366 days;
  - booking and customer phones must be Georgian mobiles (`+9955XXXXXXXX`);
  - logo and photo URLs must point into this shop's folder in the `media` bucket.
- **Trade-off:** The image URL CHECK doesn't pin the host, because the database doesn't know the
  project URL. A same-path URL on another host would pass. The risk is low: it's an `<img>` on
  the owner's own page.
- **Trade-off:** The manual-booking window also applies to service-role callers (simpler, no
  known need for more).
