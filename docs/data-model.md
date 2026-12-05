# Data model

Postgres 17 on Supabase. Everything is defined in `supabase/migrations/` and applied in filename
order. **Never edit an applied migration. Add a new one.** After a schema change, run
`npm run db:reset` and then `npm run db:types` (regenerates `src/server/db/database.types.ts`).

| Migration                               | Contents                                                                                                                                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20261205000001_schema.sql`             | Extensions (`btree_gist`, `pgcrypto` in schema `extensions`), all tables, `shop_settings_valid()`, indexes, `bookings_no_overlap`                                                             |
| `20261205000002_rls.sql`                | Revokes all anon grants, `has_shop_access()`, `is_platform_admin()`, RLS policies, column grants                                                                                              |
| `20261205000003_booking_functions.sql`  | First `create_booking()`, `rate_limit_hit()`                                                                                                                                                  |
| `20261206000001_otp_and_cancel.sql`     | `otp_verify()`, first `cancel_booking_by_token()`                                                                                                                                             |
| `20261206000002_security_hardening.sql` | `customer_sessions.shop_id`, stricter `shop_settings_valid()`, cutoff fallback in `cancel_booking_by_token()`, per-customer cap in `create_booking()` (**current version of both functions**) |

Conventions:

- All timestamps are `timestamptz` (UTC). Business time is `Asia/Tbilisi`.
- `weekday`: 0 = Sunday … 6 = Saturday.
- Phones are stored in E.164 (`^\+[1-9][0-9]{7,14}$`), e.g. `+995555123456`.
- Money is `numeric(10,2)` in GEL (`price_gel`).
- SQL functions are `set search_path = ''` and fully qualify names.
- Business errors are raised as `raise exception '<code>' using errcode = 'P0001'`. The TypeScript
  side reads `error.message` as the code (`src/server/booking-errors.ts#dbBookingError`).

## Tables

### `shops`

`id, name, slug (unique, lowercase a-z0-9-, max 40), logo_url, address, phone, custom_domain
(unique, lowercase), status ('active'|'inactive'), settings jsonb, created_at`.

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
- Rows in both tables are created with the service role (there's no UI yet). Owner signup is
  disabled in `supabase/config.jsonc`.

### `staff`, `services`, `staff_services`, `working_hours`, `time_off`

- `staff(id, shop_id, name, photo_url, sort_order, active)` and
  `services(id, shop_id, name, price_gel, duration_min 5–600, sort_order, active)`. Both have
  `unique (id, shop_id)`.
- `staff_services(shop_id, staff_id, service_id)`: which staff member performs which service.
- `working_hours(shop_id, staff_id, weekday, start_time, end_time)`: several ranges per day are
  allowed (e.g. a lunch break = two ranges). `end_time > start_time`, so overnight ranges aren't
  supported.
- `time_off(shop_id, staff_id, start_at, end_at, reason)`: absolute instants.
- **`shop_id` is denormalized** onto the child tables. **Composite foreign keys**
  `(staff_id, shop_id) → staff(id, shop_id)` (same for services) make it impossible to link rows
  across shops, and RLS can be a plain `has_shop_access(shop_id)`.
- Inactive staff and services (`active = false`) are hidden from booking but keep their history.

### `customers`

`id, phone (unique), name, created_at`.

- **Global**: one row per phone across all shops, so a customer verifies once per phone.
- Shops see a customer only through their own bookings (RLS `customers_select`).
- The name is updated when the customer enters a different one.

### `bookings`

| Column                          | Notes                                                               |
| ------------------------------- | ------------------------------------------------------------------- |
| `shop_id, staff_id, service_id` | composite FKs pin staff and service to the shop                     |
| `customer_id`                   | null for walk-ins (manual)                                          |
| `customer_name, customer_phone` | **snapshots** (also used for walk-ins)                              |
| `price_gel, duration_min`       | **snapshots** of the service at booking time                        |
| `start_at, end_at`              | `end_at = start_at + duration_min`                                  |
| `status`                        | `booked` / `done` / `cancelled` / `no_show`                         |
| `source`                        | `online` (customer) / `manual` (owner)                              |
| `cancel_token`                  | 48 hex chars (`gen_random_bytes(24)`), unique; used in `/c/{token}` |
| `reminder_sent_at`              | set by the reminder job (Milestone 5)                               |
| `cancelled_at`, `created_at`    |                                                                     |

- **`bookings_no_overlap`**: `EXCLUDE USING gist (staff_id WITH =, tstzrange(start_at, end_at,
'[)') WITH &&) WHERE (status <> 'cancelled')`. Ranges are half-open, so back-to-back bookings
  are allowed. **Never weaken this.**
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
- **authenticated** (shop owners, dashboard):
  - `has_shop_access(shop_id)`: SECURITY DEFINER, true if `shop_members` has
    `(auth.uid(), shop_id, 'owner')`.
  - `shops`: select and update own shop. The column grant allows only `name, logo_url, address,
phone, settings`; `slug`, `custom_domain` and `status` belong to the super admin.
  - `shop_members`: select own rows only.
  - `staff`, `services`, `staff_services`, `working_hours`, `time_off`: full CRUD within own
    shop.
  - `bookings`: select and update own shop. The column grant allows only `status, cancelled_at,
customer_name, customer_phone`. **No insert**: use `create_booking()`. No delete.
  - `customers`: select only when the customer has a booking in the owner's shop.
- `is_platform_admin()` exists for Milestone 6. No policies use it yet.

## SQL functions

### `create_booking(p_shop_id, p_staff_id, p_service_id, p_start_at, p_source, p_customer_id?, p_customer_name?, p_customer_phone?) → bookings`

SECURITY DEFINER. Executable by `authenticated` and `service_role`. This is the **only** way to
insert bookings. Current body: `20261206000002_security_hardening.sql`.

1. `p_source` must be `online` or `manual` (else `invalid_source`, errcode 22023).
2. If called with a user JWT (`auth.uid()` not null), the user must be an owner of the shop **and**
   `p_source = 'manual'`, else `forbidden`. Service-role calls have no uid.
3. The shop must be active (`shop_unavailable`). The service must be active and in the shop
   (`service_unavailable`), and so must the staff member (`staff_unavailable`).
4. **Online only:** `customer_required` if no customer id. Then a per-customer advisory lock, then
   a cap: at most **3 upcoming online bookings** (`status='booked'`, `source='online'`,
   `start_at > now()`) per customer per shop, else `too_many_bookings`.
5. Per-staff advisory lock `pg_advisory_xact_lock(hashtextextended('urigod:booking:staff:'||id,
0))`. **Lock order is always customer → staff** (no deadlocks).
6. **Online only:**
   - `service_not_offered` (not in staff_services);
   - `too_soon` (before now + min_notice);
   - `too_far` (local date ≥ today + max_days_ahead);
   - `not_on_slot` (local minute-of-day not a multiple of slot_step, or seconds ≠ 0);
   - `outside_working_hours` (must fit inside **one** `working_hours` row);
   - `staff_time_off` (overlaps time off).
     The buffer is applied.
7. Overlap check against non-cancelled bookings of that staff member, widened by the buffer
   (online), else `slot_taken`.
8. Insert with price/duration snapshots. An `exclusion_violation` from `bookings_no_overlap` is
   re-raised as `slot_taken`.

**Manual bookings** skip step 6 and the buffer on purpose (the owner can stay late), but can never
overlap.

### `cancel_booking_by_token(p_shop_id, p_token) → bookings`

Service-role only.

- Locks the row matched by `(cancel_token, shop_id)`.
- Errors: `not_found`, `already_cancelled`, and `too_late` (status isn't `booked`, or
  `now() > start_at − cancel_cutoff_min`; a missing cutoff falls back to 120).
- Sets `status='cancelled', cancelled_at=now()`.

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
  - Haircut + beard: 50 ₾, 45 min.
  - Kids: 30 ₾, 25 min.
- Two customers (`…c1`, `…c2`).
- A temp table `demo_day` picks the first Tue–Fri from tomorrow. Sample bookings go on that day,
  and Nika has time off the day after. This keeps the seed valid whatever day it is run.
