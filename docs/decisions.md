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
