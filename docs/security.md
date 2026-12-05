# Security

The brief says: do not cut backups, double-booking protection, RLS/permissions, HTTPS, or input
validation. This file says how each one is done and what is still open. Update it with every
change to auth, limits, tokens or permissions.

## Trust boundaries

| Actor             | How they reach data                                   | Guard                                                                                                                                                                         |
| ----------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer (public) | Server Components and Server Actions on the shop host | the server resolves the shop from the **Host header** (`requestContext` / `shopForPage`); `adminDb()` queries are always `.eq("shop_id", shop.id)`; Zod on every action input |
| Shop owner        | `userDb()` session (Milestone 4)                      | RLS `has_shop_access(shop_id)` + column grants (see data-model.md)                                                                                                            |
| Super admin       | Milestone 6                                           | `platform_admins` / `is_platform_admin()`                                                                                                                                     |
| anon key          | none                                                  | all grants revoked on tables and functions (checked: denied)                                                                                                                  |

- `src/server/**` files import `"server-only"`. The service-role key (`SUPABASE_SECRET_KEY`) is
  never sent to the client, and there's no `NEXT_PUBLIC_` secret.
- The client never sends a shop id.
- `shopForPage` checks that the `[host]` route param matches the real Host, so `/s/other-shop/…`
  requested directly is a 404.

## Double booking

There are three layers:

1. the engine `checkSlot`;
2. `create_booking()` with advisory locks and re-checks;
3. the `bookings_no_overlap` exclusion constraint.

Proven by `npm run test:race`. Details are in data-model.md.

## Customer verification (OTP)

- 4-digit code from `crypto.randomInt`, valid for 5 minutes, max 5 attempts per code (`otp_verify`).
- Only HMAC-SHA256(`OTP_SECRET`, `phone:code`) is stored. `OTP_SECRET` is ≥ 32 chars (Zod in
  `src/server/env.ts`).
- A successful verify consumes every open code for that phone.
- Logs never contain the code or the full phone (`maskPhone`, `maskPhonesIn`, code replaced with
  `••••`).
- The dev `ConsoleSmsProvider` prints codes to the server console. `createSmsProvider` throws in
  production unless a real provider is configured, and `requestOtp` then returns `sms_failed`.
  The env schema deliberately doesn't fail on this, so the rest of the site stays up.

## Device sessions

- Cookie `urigod_device`: 32 random bytes, base64url, httpOnly, sameSite=lax, secure in
  production, 180 days.
- The DB stores only the sha256 (`customer_sessions.token_hash`).
- Each session is bound to `shop_id`. A cookie replayed on another shop's host resolves to no
  customer, so shop A can't act as a customer verified on shop B.
- There's no logout UI yet. "Not you?" just switches to phone entry, and a new verification
  creates a new session.

## Cancel tokens

- `bookings.cancel_token`: 24 random bytes as 48 hex (DB default), unique.
- Checked for format (`isCancelToken`) before any DB call.
- `cancel_booking_by_token(shop_id, token)` requires the token **and** the shop from the Host, so a
  token only works on its own shop's domain.
- The cutoff is enforced in SQL. A missing cutoff falls back to 120 minutes and can't skip the
  check.

## Rate limits (`src/server/rate-limit-rules.ts`, SQL `rate_limit_hit`)

These are fixed windows in Postgres, so no Redis is needed. Rules are checked in order and the
first blocked rule stops the check, so later (more personal) buckets aren't charged. Cheap shared
buckets go first, which means an attacker blocked by the IP cap can't burn a victim's per-phone
quota.

| Action            | Rules (in order)                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Send OTP SMS      | platform `sms:global:1h` 300/h, `sms:global:1d` 2000/day (a hit logs `ALERT:`) → shop 60/h → IP 20/h → phone 1/60 s, 5/h, 10/day |
| Verify OTP        | IP 30/h → phone 15/day                                                                                                           |
| Create booking    | customer 10/h                                                                                                                    |
| Upcoming bookings | SQL cap: 3 upcoming **online** bookings per customer per shop (`too_many_bookings`)                                              |

IP key (`src/server/client-ip.ts`):

- taken from the first `x-forwarded-for` entry, else `x-real-ip` (Vercel sets both at the edge);
- IPv4 is used as-is, IPv6 is bucketed by **/64**;
- a missing or garbage IP goes to the shared strict bucket `ip:unknown`.

## Input validation

- Zod at every Server Action, plus `src/server/bookings.ts#onlineBookingInput`.
- DB CHECK constraints on names (1–100), phones (E.164), slugs, settings, durations and prices.
- Settings are also validated in TS (`src/lib/shop-settings.ts`).

## Review history

A security review (security-reviewer agent, Milestone 3) found these; all are fixed in
`20261206000002_security_hardening.sql` and the TS changes:

- Device sessions weren't bound to a shop → added `shop_id`.
- Missing settings keys could make checks null-true → every key is required, and the function
  uses `coalesce(..., false)`.
- A missing cancel cutoff could skip the cutoff → falls back to 120.
- No cap on upcoming bookings (slot hoarding) → online cap of 3. Manual bookings don't count.
- Per-phone limits could be burned by an attacker → rules are ordered cheapest/shared first.
- IPv6 rotation inside a /64 → /64 buckets. Missing IP → strict shared bucket.
- An env refine took the whole production site down without an SMS provider → moved the check into
  `createSmsProvider`.

## Open items

- A real SMS provider (the user's choice), probably with delivery-failure monitoring.
- Cleanup jobs (pg_cron, Milestone 5): expired `otp_codes`, old `rate_limits` windows, expired
  `customer_sessions`.
- A rate limit on `getAvailabilityAction` (Milestone 7). It's read-only but costs DB queries.
- Backups: Supabase daily backups on the paid plan / PITR. Decide before the pilot (Milestone 7).
- HTTPS: provided by Vercel, including custom domains (Milestone 6). Set the HSTS header then.
- Owner auth (Milestone 4): signup disabled, password ≥ 8. Owners are created by the super admin.
