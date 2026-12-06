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

| Key                   | Range     | Meaning                                                  |
| --------------------- | --------- | -------------------------------------------------------- |
| `slot_step`           | 15 or 30  | slot grid in minutes from local midnight                 |
| `min_notice_min`      | 0–10080   | earliest bookable start = now + this                     |
| `max_days_ahead`      | 1–90      | bookable days = today … today + n − 1                    |
| `buffer_min`          | 0–120     | free minutes around every existing booking (online only) |
| `cancel_cutoff_min`   | 0–10080   | online cancel allowed until start − this                 |
| `reminder_before_min` | 0–2880    | when the reminder SMS goes out (Milestone 5)             |
| `default_locale`      | `ka`/`en` | locale when no cookie is set                             |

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
| `reminder_sent_at`              | set by the reminder job (Milestone 5)                                                                          |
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
  `bookings_reminder_due_idx (start_at) WHERE status='booked' AND reminder_sent_at IS NULL` for
  Milestone 5.

### Server-only tables (no grants to anon or authenticated)

- `otp_codes(phone, code_hash, expires_at, attempts, consumed_at, created_at)`. `code_hash` =
  HMAC-SHA256(`OTP_SECRET`, `phone:code`), computed in `src/server/otp-code.ts#hashOtpCode`.
- `customer_sessions(customer_id, shop_id, token_hash unique, expires_at, created_at,
last_used_at)`. `token_hash` = sha256 hex of the cookie token. Sessions are **bound to one
  shop**: a cookie replayed on another shop's host isn't accepted.
- `rate_limits(key, window_start, count)`: fixed-window counters.

These tables are never cleaned up yet. Cleanup is planned with pg_cron in Milestone 5 (see
roadmap).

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

### `shop_settings_valid(jsonb)`, `has_shop_access(uuid)`, `is_platform_admin()`

These are described above.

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
