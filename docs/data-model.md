# Data model

Postgres 17 on Supabase. Everything is defined in `supabase/migrations/` and applied in filename
order. **Never edit an applied migration. Add a new one.** After a schema change, run
`npm run db:reset` and then `npm run db:types` (regenerates `src/server/db/database.types.ts`).

| Migration                                | Contents                                                                                                                                                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261205000001_schema.sql`              | Extensions (`btree_gist`, `pgcrypto` in schema `extensions`), all tables, `shop_settings_valid()`, indexes, `bookings_no_overlap`                                                                                                                       |
| `20261205000002_rls.sql`                 | Revokes all anon grants, `has_shop_access()`, `is_platform_admin()`, RLS policies, column grants                                                                                                                                                        |
| `20261205000003_booking_functions.sql`   | First `create_booking()`, `rate_limit_hit()`                                                                                                                                                                                                            |
| `20261206000001_otp_and_cancel.sql`      | `otp_verify()`, first `cancel_booking_by_token()`                                                                                                                                                                                                       |
| `20261206000002_security_hardening.sql`  | `customer_sessions.shop_id`, stricter `shop_settings_valid()`, cutoff fallback in `cancel_booking_by_token()` (**current version**), per-customer cap in `create_booking()`                                                                             |
| `20261207000001_dashboard.sql`           | `working_hours_no_overlap`, `set_working_hours()`, `set_staff_services()`, `bookings_status_guard` trigger, Storage bucket `media`                                                                                                                      |
| `20261207000002_dashboard_hardening.sql` | M4 security review: `create_booking()` (**current version**), Georgian-mobile CHECKs on `bookings.customer_phone` / `customers.phone`, media-URL CHECKs on `shops.logo_url` / `staff.photo_url`, `bookings_status_guard()` always stamps `cancelled_at` |
| `20261208000001_reminders.sql`           | M5: extensions `pg_cron` and `pg_net`, `claim_due_reminders()`, `cleanup_expired()`, `trigger_reminder_job()`, cron jobs `urigod-reminders` and `urigod-cleanup`                                                                                        |
| `20261208000002_reminder_https.sql`      | M5 review: `trigger_reminder_job()` refuses non-https URLs (except local hosts)                                                                                                                                                                         |

Conventions:

- All timestamps are `timestamptz` (UTC). Business time is `Asia/Tbilisi`.
- `weekday`: 0 = Sunday … 6 = Saturday.
- Phones are stored in E.164 (`^\+[1-9][0-9]{7,14}$`), e.g. `+995555123456`. Phones that receive
  SMS (`customers.phone`, `bookings.customer_phone`) must also be **Georgian mobiles**
  `^\+9955[0-9]{8}$` (CHECKs `customers_phone_ge_mobile`, `bookings_customer_phone_ge_mobile`);
  every writer normalises with `src/lib/phone.ts#normalizeGeorgianMobile`. `shops.phone` stays
  generic E.164 because landlines are allowed (`normalizeGeorgianPhone`).
- Money is `numeric(10,2)` in GEL (`price_gel`).
- SQL functions are `set search_path = ''` and fully qualify names.
- Business errors are raised as `raise exception '<code>' using errcode = 'P0001'`. The TypeScript
  side reads `error.message` as the code (`src/server/booking-errors.ts#dbBookingError`). A CHECK
  violation is SQLSTATE 23514 (`src/server/dashboard/db-errors.ts`).

## Tables

### `shops`

`id, name, slug (unique, lowercase a-z0-9-, max 40), logo_url, address, phone, custom_domain
(unique, lowercase), status ('active'|'inactive'), settings jsonb, created_at`.

`logo_url` (CHECK `shops_logo_url_media`) is null or matches
`'^https?://[^/?#]+/storage/v1/object/public/media/' || id || '/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*\.webp$'`:
a `.webp` in the `media` bucket under **this shop's own folder**. Path segments allow only
`[A-Za-z0-9_-]`, so `..`, `//`, query strings and fragments are impossible. The host is not pinned
because the DB doesn't know the project URL. This matches what `src/server/dashboard/uploads.ts`
stores (`getPublicUrl` → `<SUPABASE_URL>/storage/v1/object/public/media/<path>`). Why: owners can
PATCH `logo_url` directly through PostgREST, and the value is rendered on the public shop site.

`settings` must pass `shop_settings_valid()`. All keys are required, and the function never
returns null:

| Key                   | Range     | Meaning                                                                                         |
| --------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `slot_step`           | 15 or 30  | slot grid in minutes from local midnight                                                        |
| `min_notice_min`      | 0–10080   | earliest bookable start = now + this                                                            |
| `max_days_ahead`      | 1–90      | bookable days = today … today + n − 1                                                           |
| `buffer_min`          | 0–120     | free minutes around every existing booking (online only)                                        |
| `cancel_cutoff_min`   | 0–10080   | online cancel allowed until start − this                                                        |
| `reminder_before_min` | 0–2880    | reminder SMS goes out this many minutes before start; 0 = reminders off (`claim_due_reminders`) |
| `default_locale`      | `ka`/`en` | locale when no cookie is set                                                                    |

TS mirror: `src/lib/shop-settings.ts` (Zod `shopSettingsSchema`, used when reading a shop).

### `shop_members`, `platform_admins`

- `shop_members(user_id → auth.users, shop_id, role 'owner'|'staff')`. Only `owner` is used in
  v1, and staff logins are out of scope.
- `platform_admins(user_id)` lists the super admins.
- Rows in both tables are created with the service role (there's no UI yet). Locally, the seed
  creates the demo owner (see Seed). Owner signup is
  disabled in `supabase/config.jsonc`.

### `staff`, `services`, `staff_services`, `working_hours`, `time_off`

- `staff(id, shop_id, name, photo_url, sort_order, active)` and
  `services(id, shop_id, name, price_gel, duration_min 5–600, sort_order, active)`. Both have
  `unique (id, shop_id)`.
- `staff.photo_url` (CHECK `staff_photo_url_media`): the same rule as `shops.logo_url`, with the
  folder = the row's `shop_id`.
- `staff_services(shop_id, staff_id, service_id)`: which staff member performs which service.
- `working_hours(shop_id, staff_id, weekday, start_time, end_time)`: several ranges per day are
  allowed (e.g. a lunch break = two ranges). `end_time > start_time`, so overnight ranges aren't
  supported.
- **`working_hours_no_overlap`** (`20261207000001_dashboard.sql`): `EXCLUDE USING gist (staff_id
WITH =, weekday WITH =, tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time,
'[]') WITH &&)`. Ranges of one staff member on one weekday may neither overlap **nor touch**
  (inclusive bounds): 10–14 + 15–20 is fine, 10–14 + 14–20 must be entered as 10–20. Why: the
  engine merges touching ranges, but `create_booking()` requires a booking to fit inside one row;
  with touching ranges impossible, both agree. Write path: `set_working_hours()` (maps a violation
  to `overlapping_ranges`).
- `time_off(shop_id, staff_id, start_at, end_at, reason)`: absolute instants.
- **`shop_id` is denormalized** onto the child tables. **Composite foreign keys**
  `(staff_id, shop_id) → staff(id, shop_id)` (same for services) make it impossible to link rows
  across shops, and RLS can be a plain `has_shop_access(shop_id)`.
- Inactive staff and services (`active = false`) are hidden from booking but keep their history.

### `customers`

`id, phone (unique; Georgian mobile, CHECK customers_phone_ge_mobile), name, created_at`.

- **Global**: one row per phone across all shops, so a customer verifies once per phone.
- Written only by the server (service role) in the OTP flow
  (`src/server/customer-session.ts#createCustomerSession`), with a phone from
  `normalizeGeorgianMobile`.
- Shops see a customer only through their own bookings (RLS `customers_select`). That is why
  `create_booking()` refuses `p_customer_id` from owners (see below).
- The name is updated when the customer enters a different one.

### `bookings`

| Column                          | Notes                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `shop_id, staff_id, service_id` | composite FKs pin staff and service to the shop                                                                |
| `customer_id`                   | null for walk-ins (manual); only set by the server (service role)                                              |
| `customer_name, customer_phone` | **snapshots** (also used for walk-ins); phone null or `^\+9955[0-9]{8}$` (`bookings_customer_phone_ge_mobile`) |
| `price_gel, duration_min`       | **snapshots** of the service at booking time                                                                   |
| `start_at, end_at`              | `end_at = start_at + duration_min`                                                                             |
| `status`                        | `booked` / `done` / `cancelled` / `no_show`                                                                    |
| `source`                        | `online` (customer) / `manual` (owner)                                                                         |
| `cancel_token`                  | 48 hex chars (`gen_random_bytes(24)`), unique; used in `/c/{token}`                                            |
| `reminder_sent_at`              | set only by `claim_due_reminders()` when the reminder is **claimed** (before the SMS is sent, at-most-once)    |
| `cancelled_at`, `created_at`    | `cancelled_at` is set by the status guard trigger only                                                         |

- **`bookings_no_overlap`**: `EXCLUDE USING gist (staff_id WITH =, tstzrange(start_at, end_at,
'[)') WITH &&) WHERE (status <> 'cancelled')`. Ranges are half-open, so back-to-back bookings
  are allowed. **Never weaken this.** `done` and `no_show` bookings keep occupying their slot
  (only `cancelled` frees it).
- **Status guard** (trigger `bookings_status_guard`, `BEFORE UPDATE OF status, cancelled_at`,
  function `public.bookings_status_guard()`, current body in
  `20261207000002_dashboard_hardening.sql`, applies to every role including service_role):
  - allowed: `booked → done | no_show | cancelled`, `done | no_show → booked` (undo), and any
    status → itself. `done ↔ no_show` must go through `booked`. **`cancelled` is final.**
  - anything else raises P0001 `invalid_transition`.
  - `cancelled_at` is owned by the trigger: **always** set to `now()` when a booking becomes
    `cancelled` (a caller-supplied value is ignored, so an owner can't backdate a cancellation),
    frozen while it stays cancelled, forced to null for every other status. Inserts are not
    affected (the seed inserts cancelled rows directly).
  - Because done/no_show still hold their slot, undoing them to `booked` cannot collide with
    another booking in practice; if it ever did, the update fails with `exclusion_violation`
    (23P01), which the server maps to `slot_taken`.
  - TS mirror of the rules: `src/core/booking/status.ts`.
- Bookings are never deleted. They are cancelled.
- Indexes: `(shop_id, start_at)`, `(staff_id, start_at)`, `(customer_id)`, and a partial
  `bookings_reminder_due_idx (start_at) WHERE status='booked' AND reminder_sent_at IS NULL`, used
  by `claim_due_reminders()` (range `start_at > now() AND start_at <= now() + 2880 min`; verified
  with `EXPLAIN`).
- Updating `reminder_sent_at` does not fire `bookings_status_guard` (it only fires on `status` /
  `cancelled_at`), and owners have no column grant on it.

### Server-only tables (no grants to anon or authenticated)

- `otp_codes(phone, code_hash, expires_at, attempts, consumed_at, created_at)`. `code_hash` =
  HMAC-SHA256(`OTP_SECRET`, `phone:code`), computed in `src/server/otp-code.ts#hashOtpCode`.
- `customer_sessions(customer_id, shop_id, token_hash unique, expires_at, created_at,
last_used_at)`. `token_hash` = sha256 hex of the cookie token. Sessions are **bound to one
  shop**: a cookie replayed on another shop's host isn't accepted.
- `rate_limits(key, window_start, count)`: fixed-window counters.

They are cleaned up daily by `cleanup_expired()` (cron job `urigod-cleanup`, see Scheduled jobs).

## Access control (RLS)

- **anon has no grants** on any table or function, and default privileges are revoked too. The
  public booking site never uses the anon key against the DB.
- **service_role** (server, `adminDb()`) bypasses RLS. Server code must always scope by the shop
  resolved from the Host header.
- **authenticated** (shop owners, dashboard). Owners hold their JWT and the publishable key in the
  browser and can call PostgREST / RPC directly, so everything below (plus the CHECKs and SQL
  functions) is the real boundary; TS checks are UX:
  - `has_shop_access(shop_id)`: SECURITY DEFINER, true if `shop_members` has
    `(auth.uid(), shop_id, 'owner')`.
  - `shops`: select and update own shop. The column grant allows only `name, logo_url, address,
phone, settings`; `slug`, `custom_domain` and `status` belong to the super admin.
  - `shop_members`: select own rows only.
  - `staff`, `services`, `staff_services`, `working_hours`, `time_off`: full CRUD within own
    shop. The dashboard replaces working hours and service sets through `set_working_hours()` /
    `set_staff_services()` (SECURITY INVOKER, so the same policies apply).
  - `bookings`: select and update own shop. The column grant allows only `status, cancelled_at,
customer_name, customer_phone`; status changes are further limited by the
    `bookings_status_guard` trigger. **No insert**: use `create_booking()`. No delete.
  - `customers`: select only when the customer has a booking in the owner's shop.
- `is_platform_admin()` exists for Milestone 6. No policies use it yet.

### Storage

- Bucket **`media`** (created in `20261207000001_dashboard.sql` by inserting into
  `storage.buckets`, so the same migration creates it in production; not declared in
  `supabase/config.jsonc`): `public = true`, `file_size_limit = 307200` (300 KB),
  `allowed_mime_types = {image/webp}`. Paths: `{shop_id}/logo-{random}.webp`,
  `{shop_id}/staff/{staff_id}-{random}.webp`. Public URL:
  `/storage/v1/object/public/media/<path>`.
- **No policies on `storage.objects`** for anon or authenticated, on purpose: they can't upload,
  overwrite, delete or list (verified: 403 / empty list). Only the Next.js server writes, with the
  service role, which bypasses storage RLS. Reads go through the public URL.

## SQL functions

### `create_booking(p_shop_id, p_staff_id, p_service_id, p_start_at, p_source, p_customer_id?, p_customer_name?, p_customer_phone?) → bookings`

SECURITY DEFINER. Executable by `authenticated` and `service_role`. This is the **only** way to
insert bookings. Current body: `20261207000002_dashboard_hardening.sql`.

1. `p_source` must be `online` or `manual` (else `invalid_source`, errcode 22023).
2. If called with a user JWT (`auth.uid()` not null), the user must be an owner of the shop **and**
   `p_source = 'manual'` **and** `p_customer_id` must be null, else `forbidden`. Service-role calls
   have no uid. Why the customer rule: `customers_select` shows a customer to every shop that has a
   booking linked to them, so an owner who could link any customer id could then read that phone.
   Only the server (service role, after OTP) links customers.
3. **Manual only** (any caller, service role included): `p_start_at` must be within
   `now() − 1 day … now() + 366 days`, else `too_far`. Walk-ins entered a bit late are fine;
   typos years away are rejected.
4. The shop must be active (`shop_unavailable`). The service must be active and in the shop
   (`service_unavailable`), and so must the staff member (`staff_unavailable`).
5. **Online only:** `customer_required` if no customer id. Then a per-customer advisory lock, then
   a cap: at most **3 upcoming online bookings** (`status='booked'`, `source='online'`,
   `start_at > now()`) per customer per shop, else `too_many_bookings`.
6. Per-staff advisory lock `pg_advisory_xact_lock(hashtextextended('urigod:booking:staff:'||id,
0))`. **Lock order is always customer → staff** (no deadlocks).
7. **Online only:**
   - `service_not_offered` (not in staff_services);
   - `too_soon` (before now + min_notice);
   - `too_far` (local date ≥ today + max_days_ahead);
   - `not_on_slot` (local minute-of-day not a multiple of slot_step, or seconds ≠ 0);
   - `outside_working_hours` (must fit inside **one** `working_hours` row);
   - `staff_time_off` (overlaps time off).
     The buffer is applied.
8. Overlap check against non-cancelled bookings of that staff member, widened by the buffer
   (online), else `slot_taken`.
9. Insert with price/duration snapshots. An `exclusion_violation` from `bookings_no_overlap` is
   re-raised as `slot_taken`. A CHECK violation (e.g. a `p_customer_phone` that isn't a Georgian
   mobile) surfaces as 23514.

**Manual bookings** skip step 7 and the buffer on purpose (the owner can stay late), but can never
overlap. On the TS side they are also rate-limited to 200 per shop per day
(`manualBookingRules`, `src/server/rate-limit-rules.ts`).

### `cancel_booking_by_token(p_shop_id, p_token) → bookings`

Service-role only.

- Locks the row matched by `(cancel_token, shop_id)`.
- Errors: `not_found`, `already_cancelled`, and `too_late` (status isn't `booked`, or
  `now() > start_at − cancel_cutoff_min`; a missing cutoff falls back to 120).
- Sets `status='cancelled', cancelled_at=now()`.

### `set_working_hours(p_staff_id uuid, p_ranges jsonb) → void`

SECURITY INVOKER (RLS applies), `search_path = ''`. Executable by `authenticated` and
`service_role`; not anon. Replaces **all** `working_hours` rows of the staff member in one
transaction.

- `p_ranges`: JSON array of 0–50 objects `{"weekday": 0-6, "start": "HH:mm", "end": "HH:mm"}`,
  times `00:00`–`23:59` (`24:00` is rejected), `end > start`. `[]` clears the week.
- Order: validate shape → `select … from staff where id = p_staff_id for update` (RLS: an owner
  only sees own-shop staff; the row lock serialises concurrent saves) → delete all rows → insert
  the new ones with `shop_id` taken from the staff row.
- Errors (P0001): `invalid_input` (null/non-array, > 50 items, bad weekday/time/missing key,
  `end <= start`), `not_found` (staff doesn't exist or belongs to another shop),
  `overlapping_ranges` (`working_hours_no_overlap` violated: overlapping or touching ranges on one
  weekday).

### `set_staff_services(p_staff_id uuid, p_service_ids uuid[]) → void`

SECURITY INVOKER, `search_path = ''`, executable by `authenticated` and `service_role`; not anon.
Replaces the staff member's `staff_services` set in one transaction (duplicates ignored, `{}`
clears).

- Errors (P0001): `invalid_input` (null array, null element, > 200 ids, or a service that is
  unknown or belongs to another shop, caught as the composite FK `(service_id, shop_id)`
  violation), `not_found` (staff not visible, same rule as above).

### `otp_verify(p_phone, p_code_hash) → text`

Service-role only.

- Takes the newest unconsumed code for the phone `FOR UPDATE`.
- Returns `not_found` | `expired` | `too_many_attempts` (attempts ≥ 5) | `invalid` | `ok`.
- Every check increments `attempts`. On `ok`, it consumes **all** of that phone's open codes.

### `rate_limit_hit(p_key, p_window_seconds, p_max) → boolean`

Service-role only. It upserts the counter for the window `floor(epoch/window)*window` and returns
`count <= max`. Rules are in `src/server/rate-limit-rules.ts` (see security.md).

### `claim_due_reminders(p_limit int default 100) → table(...)`

SECURITY DEFINER, `language sql`, `search_path = ''`. **Execute: `service_role` only** (anon 401,
authenticated 403). Called by the app's reminder cron route. Returns one row per claimed booking:

| Column               | Type          | Notes                                                        |
| -------------------- | ------------- | ------------------------------------------------------------ |
| `booking_id`         | `uuid`        |                                                              |
| `shop_id`            | `uuid`        |                                                              |
| `shop_name`          | `text`        |                                                              |
| `shop_slug`          | `text`        | build the link from `shop_custom_domain` or the slug         |
| `shop_custom_domain` | `text`        | **nullable** (the generated TS type says `string`; it isn't) |
| `start_at`           | `timestamptz` | UTC; format in `Asia/Tbilisi`                                |
| `service_name`       | `text`        |                                                              |
| `staff_name`         | `text`        |                                                              |
| `customer_phone`     | `text`        | always `^\+9955[0-9]{8}$`                                    |
| `cancel_token`       | `text`        | 48 hex; cancel link `/c/{token}` on the shop's host          |

- **Due** = `status = 'booked'` and `reminder_sent_at is null` and `customer_phone ~
'^\+9955[0-9]{8}$'` and the shop is `active` and `settings.reminder_before_min > 0` (0 = off)
  and `start_at > now()` and `start_at − reminder_before <= now()` and **`created_at <= start_at −
reminder_before`** (a booking made inside the reminder window gets no reminder: the customer has
  just booked; saves SMS). Ordered by `start_at, id`.
- `p_limit` is clamped to 1…500 (null → 100).
- **Atomic claim, at-most-once:** candidates are selected `FOR UPDATE OF b SKIP LOCKED`, then
  `reminder_sent_at = now()` is set in the same statement and the joined data returned. A second
  call returns nothing for those rows; two concurrent callers never get the same row (a row
  locked by another transaction, e.g. an owner editing it, is skipped and picked up by the next
  run if still due). The claim happens **before** the SMS is sent: if the send fails, the app
  logs it and the booking is not retried (D-26). Bookings whose window passes while the job is
  down are simply not reminded once they start.
- No errors are raised. Empty result = nothing due.

### `cleanup_expired() → jsonb`

SECURITY DEFINER, plpgsql, `search_path = ''`. Execute: `service_role` (and `postgres`, the owner,
which pg_cron uses). Deletes:

- `otp_codes` with `created_at < now() − 1 day` (codes live 5 minutes; a day of history is kept
  for abuse review);
- `rate_limits` with `window_start < now() − 2 days` (the longest window is 1 day, so live
  counters are never touched);
- `customer_sessions` with `expires_at < now()`.

Returns `{"otp_codes": n, "rate_limits": n, "customer_sessions": n}`.

### `trigger_reminder_job() → bigint`

SECURITY DEFINER, plpgsql, `search_path = ''`. **No API role can execute it** (anon, authenticated
and service_role all get 42501); only `postgres` (owner, pg_cron). Reads the Vault secrets
`reminder_job_url` and `reminder_job_secret` from `vault.decrypted_secrets`. If either is missing
or empty it does nothing and returns null. Since `20261208000002_reminder_https.sql` it also
refuses (warning `ALERT: reminder_job_url must use https://`, returns null) any URL that isn't
`https://`, except `http://localhost`, `http://127.0.0.1` and `http://host.docker.internal`
(local development), so the bearer secret never travels in cleartext. Otherwise it queues
`net.http_post(url, body '{}', headers {"Content-Type": "application/json", "Authorization":
"Bearer <secret>"}, timeout_milliseconds 30000)` and returns the pg_net request id. The request is
sent asynchronously by the pg_net worker after commit; responses are in `net._http_response`
(pg_net keeps them about 6 hours). Nothing retries a failed call; the next run 5 minutes later
claims whatever is due by then.

### `shop_settings_valid(jsonb)`, `has_shop_access(uuid)`, `is_platform_admin()`

These are described above.

## Scheduled jobs (pg_cron + pg_net)

`20261208000001_reminders.sql` runs `create extension if not exists pg_cron` (lands in
`pg_catalog`, job tables in schema `cron`) and `create extension if not exists pg_net with schema
extensions` (its functions are always in schema `net`). Both are bundled with the Supabase CLI
local stack and hosted Supabase. Jobs are (re)created idempotently: `cron.unschedule` by name, then
`cron.schedule`. They run as `postgres`.

| Job (`cron.job.jobname`) | Schedule (UTC)                | Command                                |
| ------------------------ | ----------------------------- | -------------------------------------- |
| `urigod-reminders`       | `*/5 * * * *` (every 5 min)   | `select public.trigger_reminder_job()` |
| `urigod-cleanup`         | `0 3 * * *` (03:00 UTC daily) | `select public.cleanup_expired()`      |

Flow: pg_cron → `trigger_reminder_job()` → pg_net POST to the app route (URL from Vault) with
`Authorization: Bearer <reminder_job_secret>` → the route checks the bearer against `CRON_SECRET`,
calls `claim_due_reminders()` with the service role and sends the SMS (see D-25).

Inspect: `select * from cron.job;`, `select * from cron.job_run_details order by runid desc;`,
`select * from net._http_response order by id desc;`.

### Vault secrets

No secret is in a migration. `trigger_reminder_job()` reads:

| Name                  | Value                                                                             |
| --------------------- | --------------------------------------------------------------------------------- |
| `reminder_job_url`    | full URL of the app's cron route, e.g. `https://app.urigod.ge/api/cron/reminders` |
| `reminder_job_secret` | bearer token; must equal the app's `CRON_SECRET` env var                          |

Production setup (SQL editor, as `postgres`), once per project:

```sql
select vault.create_secret('https://<app host>/api/cron/reminders', 'reminder_job_url', 'URL pg_cron POSTs to for reminder SMS');
select vault.create_secret('<same value as CRON_SECRET>', 'reminder_job_secret', 'Bearer token for the reminder cron route');
-- rotate / change later:
select vault.update_secret((select id from vault.secrets where name = 'reminder_job_secret'), '<new value>');
```

Until both secrets exist the reminder job is a no-op (no error). When rotating the secret, update
Vault and `CRON_SECRET` together; calls in between get rejected by the app (no reminder is lost
because nothing is claimed before the route authorises the call).

## Seed (`supabase/seed.sql`)

"Demo Barbershop":

- id `00000000-0000-4000-8000-000000000001`, slug `demo`, served at `demo.localhost:3000`.
- Settings: step 15, notice 60, 14 days, buffer 0, cutoff 120, reminder 120, ka.
- Staff (ids `…a1`–`…a3`):
  - გიორგი: Mon–Sat 10–14 and 15–20.
  - ლუკა: Tue–Sun 11–21.
  - ნიკა: Mon–Fri 10–19.
- Services (ids `…b1`–`…b4`):
  - Haircut: 30 ₾, 30 min.
  - Beard: 20 ₾, 20 min.
  - Haircut + beard: 45 ₾, 50 min.
  - Kids: 25 ₾, 30 min.
- Two customers (`…c1`, `…c2`).
- A temp table `demo_day` picks the first Tue–Fri from tomorrow; `past_day` picks the most
  recent Tue–Fri before today. This keeps the seed valid whatever day it is run.
- Bookings (12): on the demo day 6 (online and manual, one `cancelled` with `cancelled_at`), on
  demo day + 1 two, on demo day + 2 one (Luka), and on the past day three finished ones (`done`
  online, `no_show` online, `done` manual). Nika has time off on demo day + 1.
- All seed phones are Georgian mobiles (`+9955…`) and `logo_url` / `photo_url` are null, so the
  seed passes the `20261207000002` CHECKs.
- Upcoming online bookings per customer stay within the cap of 3: `…c1` has **one**, `…c2` three.
  Keep `…c1` at ≤ 1, because `scripts/race-test.ts` books for `…c1` and would otherwise hit
  `too_many_bookings` instead of `slot_taken`.
- **Demo owner login (local only, test credentials):** `owner@demo.test` / `demo-owner-pass`,
  user id `00000000-0000-4000-8000-0000000000d1`, owner of the demo shop (`shop_members`).
  Inserted directly into `auth.users` (bcrypt via `extensions.crypt(…, extensions.gen_salt('bf'))`,
  email confirmed) and `auth.identities` (provider `email`). The `auth.users` token columns
  (`confirmation_token`, `recovery_token`, `email_change*`, `phone_change*`,
  `reauthentication_token`) are set to `''`: GoTrue fails to load a user whose token columns are
  null. Sign in at `http://app.localhost:3000/login`, or
  `POST /auth/v1/token?grant_type=password` with the publishable key.
- **Reminder job Vault secrets (local only, test values):** `reminder_job_url` =
  `http://host.docker.internal:3000/api/cron/reminders` (the DB container reaching the Next dev
  server on the host) and `reminder_job_secret` = `local-dev-reminder-secret-0123456789abcdef`
  (same value as `CRON_SECRET` in `.env.local`). Upserted by name (`vault.create_secret` /
  `vault.update_secret`) so a re-run doesn't fail. With the dev server running, reminders fire
  every 5 minutes locally; without it the pg_net call just fails ("Could not connect to server" in
  `net._http_response`). Seed bookings are created at seed time and start ≥ tomorrow, so with the
  demo shop's 120-minute reminder they become due the day they happen (if `db:reset` ran ≥ 2 h
  before).
