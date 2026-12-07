# Security

The brief says: do not cut backups, double-booking protection, RLS/permissions, HTTPS, or input
validation. This file says how each one is done and what is still open. Update it with every
change to auth, limits, tokens or permissions.

## Trust boundaries

| Actor             | How they reach data                                    | Guard                                                                                                                                                                                                      |
| ----------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer (public) | Server Components and Server Actions on the shop host  | the server resolves the shop from the **Host header** (`requestContext` / `shopForPage`); `adminDb()` queries are always `.eq("shop_id", shop.id)`; Zod on every action input                              |
| Shop owner        | `userDb()` session (Milestone 4)                       | RLS `has_shop_access(shop_id)` + column grants + `bookings_status_guard`; replace-style writes via SECURITY INVOKER RPCs `set_working_hours` / `set_staff_services` (RLS applies)                          |
| Super admin       | Server Components and Server Actions on the admin host | server-side check that the verified user has an `aal2` session (password + TOTP) and is in `platform_admins`, then the service-role client (`adminDb()`); no admin RLS policies (D-30); Zod on every input |
| anon key          | none                                                   | all grants revoked on tables and functions (checked: denied)                                                                                                                                               |

- **Owners can bypass the app.** The owner's Supabase session cookie is not httpOnly, and the
  publishable key is public, so an owner (or script running in their browser) can call PostgREST
  and RPC directly with any arguments. Only grants, RLS, column grants, CHECK constraints,
  triggers and SQL functions bind them. The Zod schemas and checks in `src/server/dashboard/` are
  UX and a first line of defence; any rule that matters must also exist in the DB. Examples from
  the M4 review: `create_booking()` refuses `p_customer_id` from owners and bounds manual start
  times, phones that receive SMS are CHECKed as Georgian mobiles, image URLs are CHECKed to point
  into the shop's own media folder, and the status trigger owns `cancelled_at`.
- **Table grants of `authenticated` are exactly select / insert / update / delete** (plus the
  column grants on `shops` / `bookings`). Until `20261209000002_admin_hardening.sql` the Supabase
  default privileges had also left `TRUNCATE`, `TRIGGER` and `REFERENCES` on every public table
  that owners can see (`shops`, `shop_members`, `bookings`, `customers`, `staff`, …): `TRUNCATE`
  is not subject to RLS, so any owner JWT could have emptied `bookings` or `shop_members` for
  **all** shops. They are revoked now (verified: `truncate public.staff` as `authenticated` →
  `permission denied for table staff`). Default privileges of role `postgres` in schema `public`
  (the owner of every migration object) no longer grant anything on new tables/sequences to anon
  or authenticated, nor `EXECUTE` on new functions to public/anon/authenticated, so **every new
  table or function must grant explicitly** (service_role still gets everything by default).
  The defaults of `supabase_admin` still grant anon/authenticated everything, but `postgres`
  can't change them and no migration creates objects as `supabase_admin`.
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
- **Password change** (Milestone 7, `changePasswordAction` in
  `src/app/dashboard/actions/password.ts` → `changePassword` in `src/server/dashboard/password.ts`,
  through `ownerAction`): Zod `changePasswordInput` (new password `PASSWORD_MIN_LENGTH` chars …
  72 UTF-8 bytes; current password 1 … 72 bytes) → `invalid_input`; `changePasswordRules`
  (5 / user / hour, every attempt counts) → `rate_limited`; then
  `auth.updateUser({ password, current_password })` on the owner's own session. **GoTrue checks
  the current password itself** (`auth.email.require_current_password = true` in
  `supabase/config.jsonc`; production: "Require current password on update" in the dashboard):
  `current_password_invalid` / `current_password_required` → `wrong_password`,
  `weak_password`, `same_password`, 429 → `rate_limited` (`changePasswordErrorFor` in
  `src/server/dashboard/password-errors.ts`). This GoTrue setting is the real guard: the access
  token is in a non-httpOnly cookie, and `PUT /auth/v1/user` can be called directly with it, so
  app-side checks alone would protect nothing (M7 review, finding 1). Sessions opened by an invite
  / recovery link are exempt in GoTrue (verified), which is what `setPassword` relies on. Other
  devices stay signed in (Supabase default; open item).

## Super admin (Milestone 6)

- **Access model (D-30):** the admin signs in with Supabase Auth email + password on the admin
  host, then with a TOTP code (Milestone 7). On every page and action the server verifies the JWT
  (`auth.getClaims()`), requires the claim `aal = "aal2"`, and checks that the user id is in
  `public.platform_admins` (`requirePlatformAdmin` / `getPlatformAdmin` in
  `src/server/admin/admin.ts`); only then does it use the **service-role client**, because the
  admin works across shops. There are **no RLS policies for platform admins**: an admin's own JWT
  has exactly the rights of any `authenticated` user in PostgREST (verified: the seed admin's JWT
  gets 403 on `admin_shop_overview` / `admin_shop_owners`). So a stolen admin browser session can
  do only what the admin UI's server actions allow, and the TS check is the gate; keep it on every
  page and action.
- **Who is an admin:** rows in `platform_admins`, inserted by hand with the SQL editor (no UI,
  no RPC). `authenticated` has no grants on the table. Remove the row to revoke access (takes
  effect on the next request; the GoTrue session itself stays valid until it expires).
- **Admin-only data:** `shops.slug`, `status`, `custom_domain`, `custom_domain_status`,
  `custom_domain_checked_at`, `custom_domain_message` are outside the owner column grant
  (verified: owner PATCH → 403). `shop_members` has only `SELECT` for `authenticated` (own rows,
  RLS) and `platform_admins` nothing (verified: owner JWT insert into `shop_members` → 403
  42501). Before `20261209000002_admin_hardening.sql` `shop_members` still carried `TRUNCATE` for
  `authenticated` (see Trust boundaries).
- **Admins are never shop members** (`20261209000002_admin_hardening.sql`, applies to every role
  including service_role): trigger `shop_members_not_platform_admin` (before insert or update on
  `shop_members`) raises P0001 `platform_admin_not_allowed` when the user is in
  `platform_admins`; trigger `platform_admins_not_shop_member` (before insert or update on
  `platform_admins`) raises P0001 `shop_member_not_allowed` when the user has any `shop_members`
  row. Why: otherwise a hijacked admin session could add the admin's own account as owner of a
  shop and then reset that account's password through the owner flows (invite / recovery link,
  set-password), taking over the admin login. Both take a per-user advisory lock, so concurrent
  inserts can't slip past each other. Verified: service role insert of the seed admin into
  `shop_members` → 400 `platform_admin_not_allowed`.
- **Owner removal is atomic:** `admin_remove_owner(shop, user)` (service_role only) locks the shop
  row, then checks and deletes in one transaction (`ok` / `not_found` / `last_owner`), so two
  concurrent removals can't leave a shop with no owner.
- **User lookup without tokens:** `admin_user_by_email(email)` (service_role only) returns user id,
  `password_set`, `is_platform_admin`, `shop_ids` for an exact case-insensitive email match, so
  the server no longer needs to generate a recovery token just to learn a user id.
- **Reporting functions** `admin_shop_overview()` and `admin_shop_owners(uuid)` are SECURITY
  DEFINER (the latter reads `auth.users`: emails, last sign-in) and executable **only by
  `service_role`** (verified with curl: anon 401, owner JWT 403, admin JWT 403, service role 200).
  Same for `admin_remove_owner(uuid, uuid)` and `admin_user_by_email(text)` (verified: anon 401,
  owner JWT 403, service role 200).
- **DB guards behind the admin UI:** reserved slugs (`shops_slug_not_reserved` /
  `is_reserved_slug()`, so a shop can't take `app`, `admin`, `www`, `api`, `ns1`, `mx`,
  `vercel`, …; full list in data-model.md), the
  custom-domain hostname CHECK (no IPs, no `www.`, no paths/ports, lowercase), and status null
  iff no domain. The DB doesn't know `ROOT_DOMAIN`; refusing urigod.ge and its subdomains,
  `localhost` etc. is a TS check in `setCustomDomainAction`.
- **Custom domains in SMS links:** `claim_due_reminders()` returns `shop_custom_domain` only when
  `custom_domain_status = 'verified'` **and** `custom_domain_checked_at > now() - 3 days`
  (`20261209000002_admin_hardening.sql`; verified-only since `20261209000001_admin.sql`), so
  reminder cancel links use the slug URL until the hosting provider reports the domain verified,
  and again as soon as a verified domain stops being re-checked (the app re-checks verified
  domains daily). The public host itself resolves to the shop as soon as it is stored.
- **Owner invites and password resets (D-29):** no email is sent. The server calls GoTrue
  `auth.admin.generateLink({ type: "invite" | "recovery" })` and builds
  `{app url}/auth/confirm?token_hash=…&type=…` from the returned `hashed_token`; the admin copies
  the link and sends it to the owner. The link is single-use and expires after the email OTP
  lifetime (`otp_expiry` 86400 s = 24 h). Anyone holding an unused link can set that owner's
  password, so it must be sent over a private channel and never logged; generating a new link
  invalidates the previous one of the same type.

### Production auth settings (Supabase dashboard, set by hand)

`supabase/config.jsonc` only configures the local stack. In the production project set:

| Setting                             | Value                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allow new users to sign up          | off (`enable_signup = false`)                                                                                                                                                   |
| Site URL                            | `https://app.urigod.ge`                                                                                                                                                         |
| Redirect URLs                       | `https://app.urigod.ge/**`, `https://admin.urigod.ge/**` (no localhost, no wildcard hosts)                                                                                      |
| Email OTP expiration (`otp_expiry`) | `86400` (24 h; the GoTrue maximum, invite/recovery link lifetime)                                                                                                               |
| MFA → TOTP (authenticator app)      | enabled (enroll + verify), matching `auth.mfa.totp` in `supabase/config.jsonc`. Required: without it no admin can reach `aal2`                                                  |
| Require current password on update  | on (`auth.email.require_current_password`; Authentication → Providers → Email). Without it any access token changes the password via `PUT /auth/v1/user` (M7 review, finding 1) |
| Confirm email                       | off (`enable_confirmations = false`; an invite link confirms the address)                                                                                                       |
| Minimum password length             | 12+ (local is 8; open item)                                                                                                                                                     |
| Email templates / SMTP              | not needed: no email is sent (D-29). Keep Supabase's built-in mailer unused (it is heavily rate-limited)                                                                        |

The confirm route is on the dashboard host (`/auth/confirm`), so the app URL in the generated
links must be the production `https://app.urigod.ge`.

### Admin session and link handling (server side, `src/server/admin/`, `src/server/dashboard/password.ts`)

- **Admin check** (`getPlatformAdmin`, React `cache`): the request Host must classify as
  `admin` (defence in depth: an admin Server Action id posted to another host is refused), then
  `auth.getClaims()` (verified JWT), then the claim `aal` must be `aal2`, then a
  `platform_admins` row (service role). Pages call `requirePlatformAdmin()` (aal1 admin →
  `/mfa`, anyone else → `/login`), actions run through `adminAction` (→ `unauthorized`).
- **Admin MFA (TOTP, Milestone 7)**: a password-only admin session is `aal1` and can reach only
  `/mfa` and the two MFA actions (`adminMfaEnrollAction`, `adminMfaVerifyAction`, wrapper
  `adminMfaAction`: admin host + verified JWT with `aal1` or `aal2` + `platform_admins`).
  Enroll: `adminMfaEnrollRules` (user 5 / 15 min) → `rate_limited`; deletes the caller's
  unverified TOTP factors, then enrolls (`already_enrolled` when a verified one exists; the
  secret / QR are returned only to the admin and never logged). Verify: code exactly 6 digits,
  `adminMfaRules` (IP 20 / 15 min → user 5 / 15 min), factor via `pickVerifyFactor` (must be one
  of the caller's own; once a verified factor exists only verified ones count, a client-sent
  unverified id is ignored), then `mfa.challengeAndVerify` on the cookie client → `aal2`
  cookies, then the caller's other unverified factors are removed (best effort); wrong / expired
  code → `invalid_code`. GoTrue signs other sessions out when a factor is verified. No recovery codes:
  a lost phone is reset by deleting the factor in the SQL editor (docs/features/super-admin.md).
  The aal claim is checked in TS only: the admin's JWT has no extra DB rights anyway (no admin
  RLS policies, D-30).
  The proxy refreshes the session on the admin host exactly as on the app host. Admin and owner
  sessions are separate because the cookies are host-only.
- **Admin sign-in** reuses the owner flow (`passwordSignIn` in `src/server/dashboard/auth.ts`)
  with its own buckets (`adminSignInRules`, table below); non-admins are signed out again
  (`not_admin`). Wrong email and wrong password look the same.
- **Cross-shop ids from the client** (`shopId`, `userId`) are Zod uuids and are looked up before
  use: unknown shop → `not_found`; an owner id must be an owner of that shop
  (`ownerAccessLink`). Removal goes through `admin_remove_owner()` (locks the shop row; `ok` /
  `not_found` / `last_owner`), so concurrent removals can't leave a shop without an owner.
- **Platform admins are never owners** (M6 review, finding 1): `inviteOwner` looks the email up
  with `admin_user_by_email()` and refuses a platform admin (`not_allowed`), `ownerAccessLink`
  refuses one too, `setPassword` signs one out (`no_shop`), and the DB trigger refuses their
  `shop_members` rows (`platform_admin_not_allowed`, mapped to `not_allowed`). So no owner flow
  can ever produce a link that sets an admin's password.
- **One shop per owner (v1, finding 6):** inviting an account that already owns another shop →
  `owner_of_other_shop` (the dashboard has no shop switcher).
- **Invite / reset links** (`src/server/admin/owners.ts`, `invite-link.ts`): built from GoTrue's
  `properties.hashed_token`, never from `action_link` (implicit flow). They are returned only in
  the action result to the admin and are **never logged by the app** (admin errors are logged as
  `[admin <action>] failed` with message + code only). The token is in the link's query string,
  so the hosting provider's request logs (Vercel) do contain it for the GET of `/auth/confirm`;
  the token is single-use and expires, which limits that exposure (finding 9). Single-use, 24 h
  (`otp_expiry`; `INVITE_LINK_TTL_MS` only displays it). Tokens are only generated for a link
  that is returned (no token is generated just to look a user up; `email_exists` is matched by
  error code only).
- **Confirm step** `app.{root}/auth/confirm?token_hash=…&type=…` (page
  `src/app/dashboard/auth/confirm/page.tsx` + `confirmLinkAction` in
  `src/app/dashboard/actions/password.ts`): the GET only validates the query
  (`readConfirmLink`) and shows a button; the POST verifies (`confirmEmailLink` → `verifyOtp`)
  and redirects to `/set-password`, so link previews and scanners can't use the token up (D-32).
  Zod on the query (`type` must be `invite` or `recovery`, so magic-link / signup / email-change
  tokens are refused even if someone crafts one). Failures → `/login?error=link_invalid`,
  logging only the GoTrue error code.
- **Set password** (`setPasswordAction`, finding 7): needs a verified session **opened by an
  invite / recovery link in the last 15 minutes** (JWT `amr` contains method `otp` — what GoTrue
  records for `verifyOtp` with both link types, verified locally; `recovery` / `invite` are also
  accepted — with a timestamp ≤ 15 min old, `isFreshLinkSession` in
  `src/server/dashboard/link-session.ts`), else `link_required`. This app-side rule only
  shapes the UI flow; what actually stops a stolen or unattended password session (`amr`
  `password`) from changing the password is GoTrue's `require_current_password` (it exempts only
  link / OTP sessions). A signed-in owner changes the password with the separate
  `changePasswordAction` (current password required, see "Owner session flow"). Also: an owner membership (else signed out,
  `no_shop`), 8+ characters and ≤ 72 UTF-8 bytes (bcrypt limit; `PASSWORD_MIN_LENGTH` in
  `src/lib/dashboard-contract.ts` mirrors `minimum_password_length`; production should raise both
  to 12+), `setPasswordRules` 10 / user / hour.
- **Admin trust:** the admin can reset any owner's password by design (they hand out the link).
  Treat the admin account as the most powerful login: a long, unique password plus TOTP
  (required since Milestone 7). `VERCEL_TOKEN` has team-wide power over Vercel (domains, deployments, env):
  treat it like `SUPABASE_SECRET_KEY` (server env only, never logged, rotate if leaked).
- **Verified-domain rule for links:** `shopSiteUrl()` (`src/server/dashboard/site-url.ts`) uses a
  custom domain only when `custom_domain_status = 'verified'`; the dashboard's "open site", the
  admin's shop list and (via `claim_due_reminders`) the reminder cancel links follow it; the SQL
  side additionally requires `custom_domain_checked_at` within the last 3 days.
  `resolveShopByHost` still serves the custom host regardless of status.
- **Stale-domain re-check (finding 3):** every reminder cron tick, after the reminders,
  `refreshStaleDomains` (`src/server/domains/refresh-stale.ts`) re-checks up to 3 verified /
  misconfigured domains not checked for 24 h, oldest first, and stores status, message and
  `custom_domain_checked_at`. A verified domain that broke becomes `misconfigured` (logged
  `ALERT:`), so links fall back to the slug URL. Bounded: starts only if the reminder run took
  < 30 s, no new check after 10 s, 10 s cap per domain; errors are logged and never change the
  cron response. If the re-check stops running (cron off, provider down), SQL stops using the
  domain in SMS links 3 days after its last successful check.
- **Domain provider:** `VERCEL_TOKEN` is server-only, sent only as the `Authorization` header to
  `api.vercel.com`, never in error messages or logs (tested). Domains are normalized and validated
  in TS (`src/lib/domain.ts`) and by the DB CHECK. Refused (finding 4): IPs, localhost,
  `ROOT_DOMAIN`, `vercel.app`, `vercel.com`, every domain in env `PLATFORM_DOMAINS` (comma
  separated; never fails the env schema), and all their subdomains, so a shop can't claim
  `admin.urigod.ge` or a deployment URL; a domain equal to, a subdomain of, or a parent of
  another shop's custom domain → `domain_taken`. A Vercel 409 on add is accepted only when the
  name is already on our project, and only after the DB check found no other shop owning it.
  Without the Vercel variables production answers `provider_unavailable`; the local simulation
  is development-only.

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
  `ALERT:`). No SMS provider → 500 `sms_unavailable`. A custom domain goes into cancel links
  only once verified: `claim_due_reminders()` returns it only when `custom_domain_status =
'verified'` and it was checked within 3 days (Milestone 6, see Super admin).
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

| Action            | Rules (in order)                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Send OTP SMS      | platform `sms:global:1h` 300/h, `sms:global:1d` 2000/day (a hit logs `ALERT:`) → shop 60/h → IP 20/h → phone 1/60 s, 5/h, 10/day                |
| Verify OTP        | IP 30/h → phone 15/day                                                                                                                          |
| Create booking    | customer 10/h                                                                                                                                   |
| Upcoming bookings | SQL cap: 3 upcoming **online** bookings per customer per shop (`too_many_bookings`)                                                             |
| Owner sign-in     | IP `login:15m:{ipKey}` 10/15 min → email `login:1h:email:{email}` 10/h (every attempt counts; `ownerSignInRules`)                               |
| Admin sign-in     | IP `admin-login:15m:{ipKey}` 10/15 min → email `admin-login:1h:email:{email}` 5/h (`adminSignInRules`)                                          |
| Set password      | user `password:set:1h:user:{userId}` 10/h (`setPasswordRules`, after an invite / reset link)                                                    |
| Change password   | user `password:change:1h:user:{userId}` 5/h (`changePasswordRules`, signed-in owner, every attempt counts)                                      |
| Admin TOTP enroll | user `admin-mfa-enroll:15m:user:{userId}` 5/15 min (`adminMfaEnrollRules`)                                                                      |
| Admin TOTP verify | IP `admin-mfa:15m:{ipKey}` 20/15 min → user `admin-mfa:15m:user:{userId}` 5/15 min (`adminMfaRules`)                                            |
| Availability      | IP `availability:1m:{ipKey}` 120/min → IP `availability:1h:{ipKey}` 2000/h (`availabilityRules`; `getAvailabilityAction` throws `rate_limited`) |
| Manual booking    | shop `booking:manual:1d:shop:{shopId}` 200/day (`manualBookingRules`, error `rate_limited`)                                                     |
| Reminder SMS      | platform `sms:reminder:global:1d` 5000/day → shop `sms:reminder:shop:{shopId}:1d` 500/day (`reminderSmsRules`; a hit logs `ALERT:`)             |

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

## HTTP headers and health endpoint (Milestone 7)

- `next.config.ts` `headers()` adds to every path: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (no page may be
  framed: clickjacking on the admin / dashboard), `Permissions-Policy: camera=(), microphone=(),
geolocation=()`. In production only (`NODE_ENV === "production"`):
  `Strict-Transport-Security: max-age=31536000`, **without** `includeSubDomains` and `preload`,
  because shops serve on custom domains whose other subdomains we don't control. Verified locally
  with curl on `demo.localhost` and `/api/health`. Pages that set their own `referrer` metadata
  (e.g. `/auth/confirm`: `no-referrer`) keep the stricter value via the meta tag.
- **No Content-Security-Policy yet** (open item): needs nonces for Next's inline scripts.
- `GET /api/health` (any host, no auth, `no-store`) returns only `{"ok":true}` (200) or
  `{"ok":false}` (503) from the reminder heartbeat (`public.job_heartbeats`, service role only).
  It reveals whether reminders run, nothing else (no timestamps, no errors). It is one cheap
  primary-key read; it isn't rate limited.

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

A security review of Milestone 5 (reminders) found these. The reminder URL https rule (finding 7) is in `20261208000002_reminder_https.sql`.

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
   (done in Milestone 6: verified-only in `claim_due_reminders()`).
7. **The bearer secret could travel over plain HTTP** if the production Vault URL were `http://` →
   fixed in `20261208000002_reminder_https.sql`: `trigger_reminder_job()` refuses non-https
   `reminder_job_url` values (local hosts excepted) and logs `ALERT:`.
8. **There is no alert when the job never reaches the app** (cron off, URL wrong, app down) →
   resolved in Milestone 7: heartbeat `public.job_heartbeats`, admin banner and `GET /api/health`
   (docs/features/reminders.md).
9. **The route answers 503 `not_configured` before checking the bearer**, so an anonymous caller
   can tell whether `CRON_SECRET` is set → accepted (tiny information; useful for debugging).
10. **`service_role` can read `vault.decrypted_secrets`** → Supabase default, accepted (that
    key already has full access).

### M6 review

A security review of Milestone 6 (super admin, owner links, custom domains) found these. DB parts
are in `20261209000002_admin_hardening.sql` (D-33), app parts in `src/server/admin/`,
`src/server/dashboard/password.ts`, `src/server/domains/` and `src/lib/domain.ts`.

1. **Admin account takeover through owner flows** (important): inviting the admin's email or
   asking for its access link produced a recovery link for the admin account → `inviteOwner`
   looks users up with `admin_user_by_email()` and refuses platform admins (`not_allowed`),
   `ownerAccessLink` refuses them too, `setPassword` signs them out (`no_shop`), and a DB trigger
   refuses `shop_members` rows for admins (`platform_admin_not_allowed`). No recovery token is
   generated just to learn a user id any more; only `error.code === "email_exists"` counts as
   "exists".
2. **No MFA on the admin account** (important, deferred) → resolved in Milestone 7: Supabase
   Auth TOTP, `getPlatformAdmin` requires `aal2`, enrollment on first login (`/mfa`).
3. **Verified domains were never re-checked** (important) → `refreshStaleDomains` runs on every
   reminder cron tick (24 h staleness, 3 per tick, bounded time), and `claim_due_reminders()`
   uses a custom domain only when verified **and** checked within 3 days.
4. **Platform domains could be claimed** → `normalizeCustomDomain` refuses `vercel.app`,
   `vercel.com`, `ROOT_DOMAIN`, env `PLATFORM_DOMAINS` and all their subdomains; parent /
   subdomain overlap with another shop's domain → `domain_taken`. A Vercel 409 is accepted only
   for a name already on our project, after the DB found no other shop owning it.
5. **Last-owner check was racy** → `admin_remove_owner()` locks the shop row.
6. **One account could own several shops** (the dashboard shows only the oldest) → inviting an
   owner of another shop → `owner_of_other_shop` (v1: one shop per owner).
7. **Any owner session could change the password** → only a session opened by an invite /
   reset link within 15 minutes (JWT `amr`), else `link_required`.
8. **Grants text in the docs was inaccurate** → corrected by the db agent (security.md,
   data-model.md; a pre-existing `TRUNCATE` grant for `authenticated` was revoked).
9. **"Links are never logged" was too strong** → the app never logs them, but hosting request
   logs contain the query string of `/auth/confirm` (single-use, 24 h; documented above).
10. **Reserved slugs were incomplete** → added `ns`, `ns1`, `ns2`, `mx`, `ftp`, `m`, `email`,
    `billing`, `vercel`, `www1`, `webmail` (SQL `is_reserved_slug()` and `src/lib/slug.ts`).

### M7 review

A security review of Milestone 7 (admin MFA, owner password change, heartbeat, headers) found
these.

1. **GoTrue changed passwords without the current password** (high): `PUT /auth/v1/user` with
   only an access token (readable from the non-httpOnly cookie) skipped both the app's
   current-password check and the 15-minute link rule → fixed:
   `auth.email.require_current_password = true` (`supabase/config.jsonc`, production dashboard
   setting in "Production auth settings"); `changePassword` sends `current_password` and maps
   `current_password_invalid` → `wrong_password`; the throw-away pre-check client was removed.
   Verified against local GoTrue v2.199.0 with a throw-away user (deleted afterwards): invite link
   → `verifyOtp` → `updateUser({ password })` without current password → ok; recovery link →
   same → ok; password session without current password → 400 `current_password_required`
   (also via a raw `PUT /auth/v1/user`); wrong current → 400 `current_password_invalid`; right
   current → ok, new password signs in, old one is refused; same password → 422
   `same_password`; short → 422 `weak_password`.
2. **`adminMfaRules` is a UX layer, not the brute-force guard.** An `aal1` access token can call
   GoTrue's `/factors/{id}/challenge` and `/verify` directly. Reaching that point needs the
   admin's password; after that, the remaining guard is GoTrue's own per-IP limit on MFA
   challenge / verify (setting `MFA_RATE_LIMIT_CHALLENGE_AND_VERIFY`, env
   `GOTRUE_MFA_RATE_LIMIT_CHALLENGE_AND_VERIFY`; the name is confirmed in the local GoTrue
   v2.199.0 binary, the default value is not: commonly cited as 15 per minute). Locally it did not
   trigger: 40 wrong codes in a row from one IP got no 429 (no `GOTRUE_RATE_LIMIT_HEADER` set, so
   the per-IP key may not resolve locally). Check the production project's Auth rate limits
   before the pilot. At about 15 tries per minute a 6-digit code still takes weeks of
   guessing on average, and the admin password must leak first.
3. **First-enrollment trust window:** until the admin enrolls, anyone with the password can enroll
   their own authenticator and reach `aal2`. Enroll right after creating the admin, from a
   trusted device, then check that `auth.mfa_factors` has exactly one verified factor for the
   admin (SQL in docs/deployment.md step 1 and docs/features/super-admin.md).
4. **A client-sent unverified factor id was accepted next to a verified factor** (low) →
   `pickVerifyFactor` accepts an unverified id only while the user has no verified TOTP factor;
   after a successful enrollment verify the remaining unverified factors are removed.
5. **Enrollment had no rate limit** (low) → `adminMfaEnrollRules` (5 / user / 15 min,
   `rate_limited`).
6. **A stolen `aal2` session can enroll an extra factor** (GoTrue allows up to
   `max_enrolled_factors` = 10) and keep access after the real admin's password is changed.
   Mitigation: the factor-count check above, run from time to time; on suspicion delete the
   extra factors and `auth.sessions` rows for the admin (SQL in super-admin.md).
7. **Access tokens outlive sign-out and factor removal:** an `aal2` access token stays valid
   until its JWT expires (`jwt_expiry`, 1 h by default), even after sign-out or deleting the
   factor, when `getClaims()` verifies the JWT locally (asymmetric signing keys; with a
   symmetric key it asks the Auth server, which also checks the session). Removing the user from
   `platform_admins` does take effect on the next request (that check reads the DB every time).
   Accepted; keep `jwt_expiry` at its default or lower, and remove the `platform_admins` row
   first when locking an admin out.
8. **Shared server-IP GoTrue sign-in bucket:** every dashboard and admin sign-in is made by the
   Next.js server, so they all share one GoTrue per-IP `sign_in_sign_ups` bucket (local 30 per
   5 min). Anyone hammering the sign-in forms can block sign-ins platform-wide for minutes (the
   app's own IP / email buckets stop most of it before GoTrue is called, but not all). Production:
   raise `sign_in_sign_ups` in the Supabase dashboard and consider Supabase Auth captcha
   (Cloudflare Turnstile, free).

## Open items

- A real SMS provider (the user's choice), probably with delivery-failure monitoring.
- Reminder delivery failures are only logged (at-most-once, D-26); no alerting yet.
- The reminder heartbeat (Milestone 7) only alerts if someone looks: set up a free external
  uptime monitor on `https://app.urigod.ge/api/health` before the pilot (alert on non-200).
- Production: create the Vault secrets `reminder_job_url` / `reminder_job_secret` and set
  `CRON_SECRET` to the same value, else no reminders are sent (the job is a silent no-op).
- Backups: Supabase daily backups on the paid plan / PITR. Decide before the pilot (Milestone 7).
- HTTPS: provided by Vercel, including custom domains (certificates are issued once DNS points to
  Vercel). HSTS is set in production (1 year, no `includeSubDomains`).
- No Content-Security-Policy header yet (needs per-request nonces for Next's inline scripts).
- Admin MFA has no recovery codes and no "trusted device"; a lost phone is reset by SQL
  (docs/features/super-admin.md). Production must enable TOTP in the Supabase dashboard.
- A broken custom domain is detected within about 24 h (stale re-check, at most 3 domains per
  5-minute tick); until then links may point at it. SQL drops it from SMS links 3 days after
  the last successful check.
- After an owner changes their password, their other devices stay signed in (Supabase default;
  a "sign out everywhere" would need `signOut({ scope: "others" })`).
- Orphaned files in the `media` bucket: the server deletes the previous object best effort; if that
  delete fails (logged as `[dashboard removeMediaObject] failed`) the file stays. No sweeper yet.
- Owner self-service "forgot password" (needs an email provider, see D-18). Until then the admin
  generates a one-time reset link (D-29).
- Production Auth: `minimum_password_length` 12+, and consider Supabase Auth captcha (Cloudflare
  Turnstile, free) on owner sign-in.
