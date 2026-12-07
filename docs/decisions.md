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
- **Consequence:** There's no self-service "forgot password". Since Milestone 6 the super admin
  creates invite and password-reset links instead of emails (D-29).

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

### D-25 Reminders scheduled by pg_cron + pg_net calling the app (M5)

- **Context:** Reminder SMS must go out every few minutes (`reminder_before_min` is per shop, in
  minutes). Vercel Hobby cron jobs run at most once a day. The `SmsProvider` (and its logging,
  masking and future real provider) lives in the Next.js app, not in the database.
- **Decision:** pg_cron job `urigod-reminders` runs every 5 minutes and calls
  `public.trigger_reminder_job()`, which POSTs via pg_net to the app's `/api/cron/reminders` with a
  bearer secret. URL and secret are Vault secrets (`reminder_job_url`, `reminder_job_secret`); the
  app checks the bearer against `CRON_SECRET`, claims due bookings with
  `claim_due_reminders()` and sends through `SmsProvider`. Housekeeping (`cleanup_expired()`) is a
  plain pg_cron SQL job (`urigod-cleanup`, 03:00 UTC), since it needs no app code.
- **Why:** Free on every plan, minute-level scheduling, one place (the app) that sends SMS. No new
  service or dependency.
- **Trade-offs:** Reminders depend on the database reaching the app over the public internet; if
  the app is down when a run fires, nothing is claimed and the next run 5 minutes later catches
  up (as long as the booking hasn't started). Precision is 5 minutes. pg_net is fire-and-forget:
  failures are visible only in `net._http_response` / app logs. Each environment needs its Vault
  secrets set by hand (the job is a silent no-op until then).

### D-26 Reminders are claimed before sending (at-most-once); no reminder for bookings made inside the reminder window (M5)

- **Context:** The brief says one reminder per booking and never send twice; SMS cost must stay
  minimal.
- **Decision:** `claim_due_reminders()` sets `reminder_sent_at` atomically (`FOR UPDATE SKIP
LOCKED`) **before** the app sends. A failed send is logged by the app and not retried. A booking
  whose `created_at` is later than `start_at − reminder_before_min` gets no reminder.
- **Why:** Claim-before-send makes duplicates impossible even with overlapping cron runs or a
  retried HTTP call. A customer who booked 30 minutes ahead has just seen the confirmation page;
  a reminder would only cost money.
- **Trade-off:** A transient SMS-provider failure (or an app crash between claim and send) means
  that booking gets no reminder. Accepted: a missed reminder is cheaper than a duplicate, and
  failures are logged. Revisit with delivery monitoring when a real SMS provider is chosen.

### D-27 Reminder SMS text in Latin transliteration, one GSM-7 SMS (M5)

- **Context:** A single Georgian character switches an SMS to UCS-2 (70 characters per part), so
  a Georgian reminder with a cancel link (73–109 characters) would be 2–3 billed SMS per booking.
- **Decision (the user chose this):** Reminders are Latin: shop and service names are
  transliterated (national system **without the ejective apostrophes**, so კ/ქ → k, წ/ც → ts),
  fixed words are transliterated Georgian (`shekhseneba`, `Gaukmeba`), and everything is reduced
  to the GSM-7 basic set (`src/core/reminders/text.ts`). Max 160 characters; the cancel URL is
  never cut, names are shortened or dropped instead (docs/features/reminders.md).
- **Why no apostrophes:** they cost characters and read as noise in an SMS; the words stay
  recognizable to Georgian readers (Latin Georgian is common in SMS).
- **Trade-off:** Less readable than Georgian script; long names get cut. Some homographs
  (კ/ქ both k). No per-language text.

### D-28 Reminder caps: platform block releases rows, shop block burns them (M5 security review)

- **Context:** Claim-before-send (D-26) means a blocked reminder is already marked as sent. When the
  platform cap (`sms:reminder:global:1d`, 5000/day) blocked, every shop's remaining reminders that
  day were silently lost because of one bad actor or bug.
- **Decision:** On a platform-cap block the run stops, and the claimed but unsent rows of that run
  get `reminder_sent_at = null` again, so the next tick retries them (and alerts again while the
  cap holds). On a per-shop block (500/day) the reminder is not sent and stays claimed (lost),
  with an `ALERT:` log.
- **Why:** The platform cap protects cost, not correctness, so innocent shops shouldn't lose
  reminders to it. A shop over 500 a day is abnormal (likely abuse). Retrying its rows would only
  re-alert every 5 minutes and charge the global bucket again.
- **Trade-off:** The release is a second write after the claim. If it fails, those reminders are
  lost (`ALERT`). The global bucket is checked first, so a shop-cap block still counts one global
  hit.

### D-29 Owner invites and password resets are one-time links the admin sends (no email service) (M6)

- **Context:** Owners are created by the super admin (signup is off), and they need a way to set
  their first password and to recover a lost one. Supabase's built-in mailer is for testing only
  (a few emails per hour); real delivery needs an SMTP provider, which is a new service and
  setup. The user chose links over SMTP.
- **Decision:** No email is sent. The admin server calls GoTrue `auth.admin.generateLink({ type:
"invite" | "recovery" })`, which creates or updates the user and returns the token data
  (`properties.hashed_token`) **without sending anything**. The server builds
  `{app url}/auth/confirm?token_hash=…&type=invite|recovery`; the admin copies it and sends it
  to the owner (WhatsApp, SMS, in person). The dashboard route verifies the token (`verifyOtp`),
  signs the user in and sends them to `/set-password`. Links are single-use and live
  `auth.email.otp_expiry` = 86400 s (24 h, the GoTrue maximum; `supabase/config.jsonc` locally,
  the Supabase dashboard in production). `admin_shop_owners()` reports `password_set` /
  `last_sign_in_at` so the admin sees who still needs a link.
- **Why:** No new service, no cost, no deliverability problems, and the admin talks to every pilot
  shop personally anyway.
- **Trade-offs:** No self-service "forgot password": a locked-out owner must ask the admin. The
  link is a bearer credential handled by a human, so it can leak through the channel it is sent
  over (mitigated: single use, 24 h, a new link replaces the old one). 24 h is the most GoTrue
  allows; an owner who misses it needs a new link. Revisit (SMTP + Supabase email templates) when
  the number of shops makes manual sending a burden.

### D-30 Admin uses the service role after a platform_admins check (no admin RLS policies) (M6)

- **Context:** The super admin works across all shops (list, create, status, owners, domains) and
  needs `auth.users` data (owner emails, last sign-in) that no RLS policy can expose safely.
- **Decision:** No RLS policies use `is_platform_admin()`. The admin server verifies the user's
  JWT and checks `platform_admins` on every page and action, then uses the service-role client.
  Cross-shop reporting is in SECURITY DEFINER functions executable only by `service_role`
  (`admin_shop_overview()`, `admin_shop_owners()`). Admins are added by hand in SQL.
- **Why:** One code path (`requirePlatformAdmin`) instead of an admin branch in every policy, so
  owner policies stay simple and can't be widened by mistake. An admin's JWT in the browser gives
  no extra PostgREST power, so a stolen admin cookie can do only what the admin actions allow.
- **Trade-offs:** The TS check is the only gate for admin features: a page or action that forgets
  `requirePlatformAdmin` runs with full service-role power. Mitigated by keeping every admin
  query in `src/server/admin/` behind that helper. No DB-level audit of who (which admin) did
  what; only one admin is expected in v1.

### D-31 Custom domains: provider interface, "pending until it works", no provider calls on page load (M6)

- **Context:** The brief asks for custom domains provisioned through the Vercel domains API.
  Locally there is no Vercel project, and the M5 review required that links (SMS cancel links)
  never use an unverified domain.
- **Decision:** `src/server/domains/` defines `DomainProvider` (`add`, `get`, `remove`,
  `expectedRecords`). `VercelDomainProvider` calls the REST API with plain `fetch` (no SDK
  dependency); `LocalDomainProvider` is a development **simulation** (pending → verified on the
  second check; `taken.*` / `fail.*` simulate errors). Without `VERCEL_TOKEN` +
  `VERCEL_PROJECT_ID`, production answers `provider_unavailable` and the env schema still passes.
  A new domain is stored `pending`; refresh stores `verified` only when the provider verified it
  **and** DNS points to it; a verified domain that breaks becomes `misconfigured`
  (`nextDomainStatus`). Only `verified` domains are used in links (`shopSiteUrl`,
  `claim_due_reminders`); the custom host resolves to the shop regardless. The admin's shop page
  shows the stored status and the expected A/CNAME records without calling the provider.
- **Why:** The interface keeps Vercel specifics in one file and lets the whole flow run locally.
  "Pending until it works" avoids calling a domain broken before the shop has even set DNS. No
  provider calls on page loads keeps the admin fast and the API rate limit untouched.
- **Background re-check (M6 review, finding 3):** every reminder cron tick re-checks up to 3
  verified / misconfigured domains not checked for 24 h (`refreshStaleDomains`,
  `src/server/domains/refresh-stale.ts`), and `claim_due_reminders()` uses a domain in SMS links
  only when it was checked within 3 days.
- **Trade-offs:** A domain that breaks is noticed within about 24 h (3 domains per 5-minute tick
  is ~860 per day, plenty for v1); until then links may point at a dead host. The re-check shares
  the cron route's 60 s budget, so it only starts when the reminders took < 30 s. Ownership TXT
  records are only in the action result (their hint is stored in `custom_domain_message`). The
  Vercel client is tested with a fake fetch only, not live.

### D-32 Invite links are used up only by a button press (POST), not by opening them (M6)

- **Context:** The first version verified the token on `GET /auth/confirm`. Chat-app link
  previews and mail / antivirus scanners fetch URLs before the recipient does, which would use up
  the single-use token, and the owner would see `link_invalid`.
- **Decision:** `GET app.{root}/auth/confirm?token_hash=…&type=…` (a page) only validates the
  query and shows a "Continue" button; the form POST (`confirmLinkAction`) verifies the token
  (`verifyOtp`), sets the session and redirects to `/set-password` (Supabase's recommended
  pattern). It also works without JavaScript.
- **Trade-off:** One extra tap for the owner. If a link still fails, the admin creates a new one
  with "access link".

### D-33 Platform admins are never shop members; new DB objects start with no API grants (M6 review)

- **Decision:** `20261209000002_admin_hardening.sql` makes `platform_admins` and `shop_members`
  disjoint with two triggers (P0001 `platform_admin_not_allowed` / `shop_member_not_allowed`),
  and changes the `postgres` default privileges in `public` so new tables, sequences and functions
  get no access for anon / authenticated (EXECUTE not even for PUBLIC).
- **Why:** The owner flows can reset an account's password (invite / recovery link,
  set-password). If an admin account could also be an owner, a hijacked admin session could add
  the admin as owner of some shop and reset the admin's own password. Default grants: the
  Supabase defaults had silently left `TRUNCATE` (which bypasses RLS) on every table for
  authenticated; explicit grants are easier to review than "revoke what you remember".
- **Trade-offs:** One person can't be both admin and owner with one email; they need two
  accounts (moving a user between roles = delete one row, insert the other). Every new migration
  object must grant `authenticated` access explicitly, or the dashboard gets
  `permission denied` (service_role still gets it by default).

### D-34 Platform admins must use TOTP MFA (aal2); owners don't (M7)

- **Context:** One admin account reaches every shop (service role after the check, D-30). A
  leaked password alone must not be enough (M6 review, finding 2).
- **Decision:** Supabase Auth TOTP (`auth.mfa.totp` enabled). `getPlatformAdmin()` requires the
  JWT claim `aal = "aal2"`; an aal1 admin is sent to `/mfa` (enroll on first login, then a 6-digit
  challenge each sign-in). Owners keep password-only login.
- **Why:** TOTP is free (no SMS cost, no new service), built into Supabase, and works with any
  authenticator app. Owners are many and less technical; their access is limited to one shop by RLS.
- **Trade-offs:** No self-service recovery: a lost phone needs the SQL in
  docs/features/super-admin.md (delete the factor as `postgres`, then enroll again); no recovery
  codes. aal2 is enforced in TypeScript (`getPlatformAdmin`), not in RLS, like the rest of the
  admin check (D-30). Local testing of the admin needs an authenticator app too.

### D-35 Real SMS provider deferred; "console" stays the only provider (M7)

- **Decision (user, 2026-12-06):** Keep printing SMS to the server log and leave a documented
  placeholder slot (`SMS_PROVIDERS` in `src/server/sms/index.ts`, `PRODUCTION_SMS_PROVIDERS` in
  `src/server/env.ts`, steps in docs/deployment.md "SMS provider"). The adapter is written once the
  user has an account with a Georgian provider.
- **Consequence:** Production refuses to send OTP codes and reminders until then (D-16), so the
  pilot can't take online bookings before the provider is added.

### D-36 Reminder heartbeat in the DB + public `/api/health` instead of a paid monitoring service (M7)

- **Decision:** The cron route upserts `job_heartbeats('reminders', now())` only after a run that
  answered 200 (a 500 such as `misconfigured` or `sms_unavailable` must not look healthy); the admin layout shows
  a red banner and `GET /api/health` answers 503 when the last run is older than 15 minutes.
- **Why:** Nothing alerted when pg_cron never reached the app (cron off, wrong Vault URL or secret,
  app down). A free external uptime monitor polling `/api/health` covers "app down" and "cron
  broken" with no new dependency.
- **Trade-offs:** `/api/health` is public (body only `{"ok":…}`); anyone can learn whether
  reminders run. Alerting on `ALERT:` log lines still needs Vercel log search by hand.

### D-37 HSTS without includeSubDomains, no CSP yet (M7)

- **Decision:** `next.config.ts` sends `Strict-Transport-Security: max-age=31536000` in
  production only, plus nosniff, `X-Frame-Options: DENY`, a strict Referrer-Policy and a
  Permissions-Policy. No `includeSubDomains` / `preload`, no Content-Security-Policy.
- **Why:** The same app answers on shops' own domains; `includeSubDomains` would force HTTPS on
  subdomains the shop owner controls, not us. A CSP needs nonces for Next's inline scripts and
  careful testing; it is a post-pilot item.

### D-38 X-Frame-Options DENY: no booking widget in an iframe (M7)

- **Context:** `next.config.ts` sends `X-Frame-Options: DENY` on every host (D-37), which
  stops clickjacking on the admin and dashboard but applies to the shop booking pages too.
- **Decision:** Keep `DENY` everywhere for the pilot. Shops link to their booking site (slug
  subdomain or own domain) instead of embedding it in an iframe on their own website.
- **Why:** One header rule for all hosts is simple and safe; no pilot shop has asked for an
  embedded widget, and a link works on every website and social profile.
- **Trade-offs:** A shop can't embed the booking page on its existing site. Revisit after the
  pilot with a per-shop allow-list: `Content-Security-Policy: frame-ancestors <shop's site>` on
  shop hosts only (set in the proxy per resolved shop), keeping `DENY` on the app and admin hosts.

### D-39 Every table grant is explicit; never rely on Supabase's default privileges (deploy)

- **Context:** The first production deploy answered 500: "permission denied for table shops".
  The migrations had only revoked privileges and relied on Supabase's default privileges to give
  anon / authenticated / service_role access to new public tables. The local CLI stack still
  applies those defaults; new hosted projects don't.
- **Decision:** `20261211000001_explicit_grants.sql` grants exactly the local privileges
  (service_role DML on all tables; authenticated SELECT plus the column UPDATEs on shops /
  bookings and DML on the catalog tables) and sets default privileges so future tables give
  service_role DML. Every new table must grant authenticated explicitly (also D-33).
- **How to check:** compare `has_table_privilege(role, table, priv)` for the three roles on the
  local and the production database after each schema change (the migration was verified to
  change nothing locally).
