# Security

The brief says: do not cut backups, double-booking protection, RLS/permissions, HTTPS, or input
validation. This file says how each one is done and what is still open. Update it with every
change to auth, limits, tokens or permissions.

## Trust boundaries

| Actor             | How they reach data                                   | Guard                                                                                                                                                                             |
| ----------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer (public) | Server Components and Server Actions on the shop host | the server resolves the shop from the **Host header** (`requestContext` / `shopForPage`); `adminDb()` queries are always `.eq("shop_id", shop.id)`; Zod on every action input     |
| Shop owner        | `userDb()` session (Milestone 4)                      | RLS `has_shop_access(shop_id)` + column grants + `bookings_status_guard`; replace-style writes via SECURITY INVOKER RPCs `set_working_hours` / `set_staff_services` (RLS applies) |
| Super admin       | Milestone 6                                           | `platform_admins` / `is_platform_admin()`                                                                                                                                         |
| anon key          | none                                                  | all grants revoked on tables and functions (checked: denied)                                                                                                                      |

- **Owners can bypass the app.** The owner's Supabase session cookie is not httpOnly, and the
  publishable key is public, so an owner (or script running in their browser) can call PostgREST
  and RPC directly with any arguments. Only grants, RLS, column grants, CHECK constraints,
  triggers and SQL functions bind them. The Zod schemas and checks in `src/server/dashboard/` are
  UX and a first line of defence; any rule that matters must also exist in the DB. Examples from
  the M4 review: `create_booking()` refuses `p_customer_id` from owners and bounds manual start
  times, phones that receive SMS are CHECKed as Georgian mobiles, image URLs are CHECKed to point
  into the shop's own media folder, and the status trigger owns `cancelled_at`.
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

## Owner accounts (dashboard auth)

- Supabase Auth email + password. Public signup is disabled (`enable_signup: false` in
  `supabase/config.jsonc`), minimum password length 8. Production owners are created by the super
  admin (Milestone 6).
- **Local seed login** (test credentials, local only, never in production):
  `owner@demo.test` / `demo-owner-pass`, owner of the demo shop. It exists only because
  `supabase/seed.sql` inserts it into `auth.users`; the seed never runs against production
  (`supabase db push` doesn't seed).
- What an owner can do is decided in the DB, not only in TS: RLS `has_shop_access(shop_id)`, the
  column grants on `shops` / `bookings`, and the `bookings_status_guard` trigger (`cancelled` is
  final, `invalid_transition`). Verified with the seed owner's JWT against PostgREST: another
  shop's staff → `not_found`, another shop's service → `invalid_input`, direct insert for another
  shop → 42501 RLS violation, cancelled → booked → `invalid_transition`; anon → 401 permission
  denied on the new RPCs and tables.

### Owner session flow (server side, `src/server/dashboard/`)

- **Sign-in** (`auth.ts#signIn`, action `signInAction`): Zod (email trimmed + lowercased) → rate
  limit `ownerSignInRules` (see the table below) → `signInWithPassword` with the cookie-writing
  `userDb()` client (cookies `sb-*-auth-token`, `@supabase/ssr` defaults: path `/`, sameSite=lax,
  **not httpOnly**, 400 days; host-only, so they never reach shop domains) → the account must have a `shop_members` row with role `owner`, else it is
  signed out again and gets `no_shop`. Wrong email and wrong password both return
  `invalid_credentials` (no account enumeration). GoTrue 429 → `rate_limited`.
- **Session refresh** happens in `src/proxy.ts`, **only on the app and admin hosts** and only when
  an `sb-*-auth-token` cookie is present: `createServerClient` + `auth.getClaims()` refreshes an
  expired access token and the new cookies are set on the request (for the page) and on the rewrite
  response (with `Cache-Control: no-store` from `@supabase/ssr`). Shop hosts never touch auth or the
  DB in the proxy. The proxy is **not** an auth check.
- **Verification** (`owner.ts#getOwner`, React `cache` per request): `auth.getClaims()` verifies the
  JWT (signature against the project's JWKS, or a call to the Auth server for symmetric keys);
  unverified cookie content is never trusted. The shop is the oldest `shop_members` row with role
  `owner`, read with the user's own RLS client. Pages call `requireOwner()` (→ redirect `/login`);
  actions call `getOwner()` through `ownerAction` (→ `unauthorized`).
- **Every dashboard query** runs with the owner's RLS session **and** `.eq("shop_id", owner.shop.id)`
  (or `id = shop.id` on `shops`); child ids from the client (staff, booking, time off) are always
  re-checked against that shop before use. The client never sends a shop id.
- **Sign-out** (`signOutAction`): `auth.signOut({ scope: "local" })` (this device only), then
  `redirect("/login")`.

## Storage (images)

- One public bucket `media` (logos, staff photos): 300 KB max, `image/webp` only, enforced by
  Storage itself (415 / 413 otherwise) in addition to the server check (RIFF/WEBP header).
- **Only the server writes**, with the service role. `storage.objects` has **no policies** for
  anon or authenticated, so a browser holding the publishable key or an owner JWT can't upload,
  overwrite, delete or list (verified: 403 AccessDenied, list returns `[]`). The server must put
  files under the owner's own `{shop_id}/` prefix. The DB checks the **saved URL** (not the
  object): CHECKs `shops_logo_url_media` / `staff_photo_url_media` require null or
  `https?://<host>/storage/v1/object/public/media/<own shop_id>/<segments>.webp` (segments
  `[A-Za-z0-9_-]+`, so no `..`, query or fragment). An owner PATCHing the column directly can't
  point the public site at an external URL path, `javascript:` or another shop's folder. The host
  itself is not pinned (the DB doesn't know the project URL), so a URL on another host with the
  same path shape would pass; that is accepted as low risk (it is still an `<img>` of a `.webp`
  path).
- Files are publicly readable by URL (`/storage/v1/object/public/media/…`), which is fine for
  logos and staff photos shown on the public site. Don't put anything private in this bucket.
- Old files aren't deleted automatically when a logo/photo is replaced or removed unless the server
  does it (orphan cleanup is an open item).
- **Server upload pipeline** (`src/server/dashboard/uploads.ts`, pure checks in `image.ts`):
  1. the owner is resolved first (`unauthorized` otherwise); for staff photos the staff id must
     belong to the owner's shop (`not_found`) before anything is stored;
  2. `validateWebpUpload`: `file.type === "image/webp"`, 1 byte … `UPLOAD_MAX_BYTES` (300 KB,
     checked on `file.size` before buffering), bytes 0–3 `RIFF` and 8–11 `WEBP`, a readable
     `VP8 ` / `VP8L` / `VP8X` header, and width and height ≤ `IMAGE_MAX_PX` (256) read from that
     header (`invalid_image` / `too_large`). The image is not decoded; a file that passes is at worst
     a broken picture served as `image/webp`;
  3. the object path is built by the server only: `{shop_id}/logo-{16 hex}.webp` or
     `{shop_id}/staff/{staff_id}-{16 hex}.webp` (`randomBytes(8)`), `upsert: false`;
  4. the public URL is saved with the owner's session (`shops.logo_url` / `staff.photo_url`); if
     that fails the new object is removed;
  5. the previous object is deleted best effort, **only** if `mediaObjectPath()` proves it is in
     bucket `media` under this shop's `{shop_id}/` folder (other URLs, e.g. set by hand, are left
     alone). Remove actions clear the column, then delete the object the same way.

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
| Owner sign-in     | IP `login:15m:{ipKey}` 10/15 min → email `login:1h:email:{email}` 10/h (every attempt counts; `ownerSignInRules`)                |
| Manual booking    | shop `booking:manual:1d:shop:{shopId}` 200/day (`manualBookingRules`, error `rate_limited`)                                      |

**Owner sign-in limits are a UX layer, not the brute-force guard.** GoTrue's
`POST /auth/v1/token?grant_type=password` is public (publishable key) and can be called directly,
skipping `ownerSignInRules`. The real guard is GoTrue's own per-IP limits (`supabase/config.jsonc`
`auth.rate_limit`: `sign_in_sign_ups` 30 per 5 min, `token_refresh` 150 per 5 min; production
values are set in the Supabase dashboard). Because the dashboard's sign-ins are made by the
Next.js server, they all come from the server's IP and **share** that GoTrue bucket across all
owners. Known, minor: anyone can burn the email bucket (`login:1h:email:…`, 10/h) to lock an owner
out of the app's sign-in form for up to 1 hour. Production actions: raise
`minimum_password_length` to 12+ (currently 8), and consider Supabase Auth captcha (Cloudflare
Turnstile, free).

Manual bookings: besides the 200/day cap, `create_booking()` rejects manual start times outside
`now() − 1 day … now() + 366 days` (`too_far`, mapped to the form error `too_far` by
`src/server/dashboard/bookings.ts#createManualBooking`). The dashboard calendar query is capped
at 1000 bookings (`CALENDAR_MAX_BOOKINGS` in `src/server/dashboard/calendar.ts`, logged when
reached), so a flood of bookings can't make one page load unbounded.

IP key (`src/server/client-ip.ts`):

- taken from the first `x-forwarded-for` entry, else `x-real-ip` (Vercel sets both at the edge);
- IPv4 is used as-is, IPv6 is bucketed by **/64**;
- a missing or garbage IP goes to the shared strict bucket `ip:unknown`.

## Input validation

- Zod at every Server Action, plus `src/server/bookings.ts#onlineBookingInput`.
- Dashboard: every input schema is in `src/server/dashboard/schemas.ts` (tested), mirroring the
  DB CHECKs and the RPC caps (≤ 50 working ranges, ≤ 200 service ids, time off ≤ 366 days).
- DB CHECK constraints on names (1–100), phones (E.164; Georgian mobile `^\+9955[0-9]{8}$` for
  `customers.phone` and `bookings.customer_phone`, which receive SMS), image URLs (own media
  folder, `.webp`), slugs, settings, durations and prices.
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

### M4 review

A security review of the Milestone 4 dashboard found these DB-level issues; fixed in
`20261207000002_dashboard_hardening.sql` (verified with the seed owner's JWT via PostgREST and in
rolled-back transactions as `authenticated` / `service_role`):

- An owner could call `create_booking()` with another shop's `p_customer_id`, which made that
  customer visible through `customers_select` (phone leak) → with a user JWT, `p_customer_id`
  must be null, else `forbidden`.
- Manual bookings had no date bounds → start must be within `now() − 1 day … now() + 366 days`,
  else `too_far` (all callers).
- `bookings.customer_phone` / `customers.phone` accepted any E.164 number, so an owner could make
  the reminder job SMS foreign or premium numbers → CHECKs require a Georgian mobile.
- `shops.logo_url` / `staff.photo_url` accepted any string (external tracking URLs, other shops'
  files) → CHECKs pin them to the shop's own media folder and `.webp`.
- `bookings_status_guard` kept a caller-supplied `cancelled_at`, so cancellations could be
  backdated → it now always stamps `now()`.
- Owner sign-in limits are bypassable (direct GoTrue calls) → documented above; GoTrue limits are
  the real guard, production password length and captcha are open items.

## Open items

- A real SMS provider (the user's choice), probably with delivery-failure monitoring.
- Cleanup jobs (pg_cron, Milestone 5): expired `otp_codes`, old `rate_limits` windows, expired
  `customer_sessions`.
- A rate limit on `getAvailabilityAction` (Milestone 7). It's read-only but costs DB queries.
- Backups: Supabase daily backups on the paid plan / PITR. Decide before the pilot (Milestone 7).
- HTTPS: provided by Vercel, including custom domains (Milestone 6). Set the HSTS header then.
- Orphaned files in the `media` bucket: the server deletes the previous object best effort; if that
  delete fails (logged as `[dashboard removeMediaObject] failed`) the file stays. No sweeper yet.
- Owner password reset / "forgot password" (needs an email provider, see D-18).
- Production Auth: `minimum_password_length` 12+, and consider Supabase Auth captcha (Cloudflare
  Turnstile, free) on owner sign-in.
