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

## Reminder job and housekeeping (Milestone 5, `20261208000001_reminders.sql`)

- **Trigger:** pg_cron job `urigod-reminders` (every 5 min) runs `public.trigger_reminder_job()`,
  which POSTs via pg_net to the app's `/api/cron/reminders` with `Authorization: Bearer
<reminder_job_secret>`. URL and secret live in **Supabase Vault** (`reminder_job_url`,
  `reminder_job_secret`), never in migrations or the repo (the local test value in
  `supabase/seed.sql` is local only; the seed never runs in production). The app route must
  compare the bearer with `CRON_SECRET` (constant-time) before doing anything, and both values
  must be rotated together (see data-model.md, Vault secrets).
- **https only** (`20261208000002_reminder_https.sql`): `trigger_reminder_job()` refuses a
  `reminder_job_url` that isn't `https://`, except the local development hosts `localhost`,
  `127.0.0.1` and `host.docker.internal` (with an optional port). A refused URL raises the warning
  `ALERT: reminder_job_url must use https://` and sends nothing, so the bearer secret never travels in
  clear text.
- **Vault readable by service_role (known, accepted):** `vault.decrypted_secrets` is readable by
  `service_role` (Supabase default). The service-role key already bypasses everything, so this adds
  no new exposure. Keep that key server-only.
- **Who can run what** (verified with curl against `/rest/v1/rpc/...`):
  - `claim_due_reminders(int)`: service_role only (anon 401, authenticated 403, service_role 200);
  - `cleanup_expired()`: service_role only (same results);
  - `trigger_reminder_job()`: no API role at all (anon 401, authenticated and service_role 403);
    only `postgres` / pg_cron. It reads Vault, so it must never become callable.
- **At-most-once SMS:** `claim_due_reminders()` stamps `reminder_sent_at` under `FOR UPDATE SKIP
LOCKED` before the app sends; concurrent or repeated calls (overlapping cron runs, a retried
  HTTP call) never return the same booking twice. A failed send is logged, not retried (D-26).
- **SMS cost/abuse bounds:** only `booked` bookings with a Georgian mobile (`^\+9955[0-9]{8}$`,
  also a CHECK) of an **active** shop with reminders on; no reminder for bookings created inside
  the reminder window; max 500 per call (the app asks for 50), one call per 5 minutes.
- **Manual-booking abuse bound (accepted):** an owner can make the platform text arbitrary
  Georgian mobiles through manual bookings, at most about 200 per shop per day
  (`manualBookingRules`), and each gets one reminder. This is accepted because owners are vetted
  (accounts are created by the super admin). The owner-controlled parts of the SMS (shop and
  service name) go through `smsName()`, so they can't carry a link, see below.
- **pg_net grants (known, accepted):** Supabase grants `EXECUTE` on `net.http_get` /
  `net.http_post` and `USAGE` on schema `net` to anon, authenticated and service_role (owned by
  `supabase_admin`; `postgres` can't revoke it). It is not reachable: schema `net` is not in the
  PostgREST exposed schemas or `extra_search_path`, and no public function calls it with the
  caller's rights. Don't add `net` to `api.schemas` or write a SECURITY INVOKER wrapper.
- **App route `POST /api/cron/reminders`** (`src/app/api/cron/reminders/route.ts`): the proxy
  skips `/api/`, so it answers on every host and authenticates itself.
  - **Secret rules:** `cronSecretProblem()` (`src/server/reminders-auth.ts`) → 503
    `not_configured` with an `ALERT:` log naming the reason when `CRON_SECRET` is unset or empty,
    shorter than 32 chars, or, in production, equal to the known local value
    `local-dev-reminder-secret-0123456789abcdef` (`LOCAL_CRON_SECRET`). The env schema accepts any
    string on purpose: a typo only disables reminders and doesn't take the site down (an env parse
    error would break every page).
  - **The 503 comes before the auth check (accepted).** An unauthenticated caller can learn that
    reminders aren't configured. That reveals no secret, and it makes misconfiguration visible
    in `net._http_response`.
  - **Auth:** `isAuthorizedCronRequest` compares SHA-256(header) with
    SHA-256(`Bearer {CRON_SECRET}`) using `crypto.timingSafeEqual` (constant time, no length
    leak). A mismatch → 401 `{error:"unauthorized"}` with no detail. GET → 405.
  - A caller holding the secret can at worst trigger the job early: rows are only claimed when
    due, and the caps still apply.
- **Refuse before claiming:** `runReminderJob` checks the config before it calls
  `claim_due_reminders`, so a broken deploy burns no reminders. In production, a `ROOT_DOMAIN`
  of `localhost` or one without a dot → 500 `misconfigured` (`ReminderMisconfiguredError`,
  `ALERT:`). No SMS provider → 500 `sms_unavailable`. Custom domains are put into cancel links
  as stored, so they **must be verified before an admin sets them** (Milestone 6).
- **Owner-controlled text:** shop and service names go through `smsName()`
  (`src/core/reminders/text.ts`): transliteration and GSM-7, then only letters, digits, space and
  `& ' -` are kept, and `. / : @ _` and everything else become spaces. A name like
  `Gaukmeba: evil.ge/c/x` therefore can't put a second link or a fake cancel URL into a
  platform-sent SMS. The real cancel URL is built by the server and is never altered.
- **Reminder caps** (`reminderSmsRules`, separate buckets from OTP, global first):
  - **Platform** `sms:reminder:global:1d` 5000/day. When it blocks, the run **stops**. Every
    claimed but unsent row of this run is **released** (`reminder_sent_at = null`, filtered by
    the claimed ids and their shop ids and `reminder_sent_at is not null`) and retried on the next
    tick. One `ALERT:` is logged per run. If the release fails, `ALERT` is logged and those
    reminders are lost.
  - **Shop** `sms:reminder:shop:{shopId}:1d` 500/day. A blocked reminder is not sent and **stays
    claimed (lost)**, with `ALERT: reminder SMS cap … shop {id}`. This is deliberate: a shop over
    500 per day is abnormal, and retrying would re-alert every tick. Its global hit was already
    counted (accepted).
- **Run bounds:** batches of 50, at most 10 claims, no new claim after 20 s, 10 sends in parallel,
  and each send times out after 5 s (`REMINDER_SEND_TIMEOUT_MS`). Worst case per batch:
  5 rounds × 5 s = 25 s, so a run ends by about 45 s, inside `maxDuration` 60.
- **Loss paths** (at-most-once, D-26): provider error, send timeout (the SMS may still arrive),
  rate-limit DB error, malformed row, shop cap, the function being killed between claim and send,
  and a failed release.
- **Logs:** reminder logs carry the booking id and `maskPhone(phone)`. Provider error text is
  passed through `maskPhonesIn`, and 48-hex tokens are replaced by `<token>`. The cancel token is
  never logged, except by the dev-only `ConsoleSmsProvider`, which prints the whole SMS (as it does
  for OTP codes).
- **Cleanup:** cron job `urigod-cleanup` (03:00 UTC daily) runs `cleanup_expired()`: OTP codes
  older than 1 day, rate-limit windows older than 2 days, expired device sessions.

## Rate limits (`src/server/rate-limit-rules.ts`, SQL `rate_limit_hit`)

These are fixed windows in Postgres, so no Redis is needed. Rules are checked in order and the
first blocked rule stops the check, so later (more personal) buckets aren't charged. Cheap shared
buckets go first, which means an attacker blocked by the IP cap can't burn a victim's per-phone
quota.

| Action            | Rules (in order)                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Send OTP SMS      | platform `sms:global:1h` 300/h, `sms:global:1d` 2000/day (a hit logs `ALERT:`) → shop 60/h → IP 20/h → phone 1/60 s, 5/h, 10/day    |
| Verify OTP        | IP 30/h → phone 15/day                                                                                                              |
| Create booking    | customer 10/h                                                                                                                       |
| Upcoming bookings | SQL cap: 3 upcoming **online** bookings per customer per shop (`too_many_bookings`)                                                 |
| Owner sign-in     | IP `login:15m:{ipKey}` 10/15 min → email `login:1h:email:{email}` 10/h (every attempt counts; `ownerSignInRules`)                   |
| Manual booking    | shop `booking:manual:1d:shop:{shopId}` 200/day (`manualBookingRules`, error `rate_limited`)                                         |
| Reminder SMS      | platform `sms:reminder:global:1d` 5000/day → shop `sms:reminder:shop:{shopId}:1d` 500/day (`reminderSmsRules`; a hit logs `ALERT:`) |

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

### M5 review

A security review of Milestone 5 (reminders) found these. Findings 7 and 9 were handled by the
lead outside the app code and are not described here yet (TODO for the lead: fill them in). The
reminder URL https rule from that work is in `20261208000002_reminder_https.sql`.

1. **Owner-controlled names in a platform SMS** could carry links or a fake cancel URL →
   `smsName()` keeps only letters, digits, space and `& ' -` (tests:
   `"Gaukmeba: evil.ge/c/x"`, `"http://x.y"`).
2. **Env typos could take the site down** (Zod `min(32)` on `CRON_SECRET`, strict
   `APP_PORT`) → `CRON_SECRET` is any string in the schema, and the route checks it
   (`cronSecretProblem`, 503 + ALERT, including the local value in production). `APP_PORT`
   uses `.catch(3000)`. The 503 before auth is accepted.
3. **The time budget could overrun `maxDuration`** → 5 s timeout per send, batch 50,
   concurrency 10, no new claim after 20 s (worst case about 45 s). The loss paths are documented.
4. **The global cap burned every shop's reminders** → on a global block the run stops and the
   unsent claimed rows are released for the next tick. A shop-cap block still burns the row
   (documented).
5. **A booking cancelled between claim and send still gets the SMS** → accepted (a window of a
   few seconds; the cancel page shows it as cancelled).
6. **A production deploy with `ROOT_DOMAIN=localhost` (or no dot)** would send dead links →
   refused before claiming (500 `misconfigured`). Custom domains must be verified before use
   (Milestone 6).
7. **The bearer secret could travel over plain HTTP** if the production Vault URL were `http://` →
   fixed in `20261208000002_reminder_https.sql`: `trigger_reminder_job()` refuses non-https
   `reminder_job_url` values (local hosts excepted) and logs `ALERT:`.
8. **There is no alert when the job never reaches the app** (cron off, URL wrong, app down) →
   open item, see below and roadmap Milestone 7.
9. **The route answers 503 `not_configured` before checking the bearer**, so an anonymous caller
   can tell whether `CRON_SECRET` is set → accepted (tiny information; useful for debugging).
10. **`service_role` can read `vault.decrypted_secrets`** → Supabase default, accepted (that
    key already has full access).

## Open items

- A real SMS provider (the user's choice), probably with delivery-failure monitoring.
- Reminder delivery failures are only logged (at-most-once, D-26); no alerting yet.
- No alert when the reminder job never reaches the app (pg_cron disabled, wrong Vault URL or
  secret, app down): pg_net failures only show in `net._http_response`. Idea: a heartbeat, where
  the route records its last successful run and an external uptime check or the admin page flags
  it when that is older than 15 minutes (Milestone 7).
- Custom domains go into reminder cancel links as stored; they must be verified (DNS / Vercel)
  before an admin sets them (Milestone 6).
- Production: create the Vault secrets `reminder_job_url` / `reminder_job_secret` and set
  `CRON_SECRET` to the same value, else no reminders are sent (the job is a silent no-op).
- A rate limit on `getAvailabilityAction` (Milestone 7). It's read-only but costs DB queries.
- Backups: Supabase daily backups on the paid plan / PITR. Decide before the pilot (Milestone 7).
- HTTPS: provided by Vercel, including custom domains (Milestone 6). Set the HSTS header then.
- Orphaned files in the `media` bucket: the server deletes the previous object best effort; if that
  delete fails (logged as `[dashboard removeMediaObject] failed`) the file stays. No sweeper yet.
- Owner password reset / "forgot password" (needs an email provider, see D-18).
- Production Auth: `minimum_password_length` 12+, and consider Supabase Auth captcha (Cloudflare
  Turnstile, free) on owner sign-in.
