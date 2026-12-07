# Super admin and custom domains

**Status:** done, not committed (server layer + UI) · **Milestone:** 6 · **Last updated:** 2026-12-06

## Specification

The platform operator (super admin) manages every shop from `admin.{ROOT_DOMAIN}`
(`http://admin.localhost:3000` locally). Only users listed in `public.platform_admins` get in.
Local seed login: `admin@urigod.test` / `demo-admin-pass` (local only).

What the admin can do:

1. **Sign in / out** with email + password. A valid account that is not a platform admin gets
   `not_admin` and is signed out again. Admin and dashboard sessions are separate (cookies are
   host-only). **Then TOTP (Milestone 7):** the password alone gives an `aal1` session, which
   reaches only `/mfa`. First time (no verified factor): enroll an authenticator app (QR code
   or base32 secret) and confirm with a 6-digit code. Later sign-ins: enter the current 6-digit
   code. Only an `aal2` session (password + TOTP) reaches any admin page or action. See
   "Admin MFA (TOTP)" below.
2. **Shop list** (`/`): every shop, newest first, with status, custom domain + its status, owner
   emails, booking counts (total, last 30 days, upcoming; cancelled bookings never counted) and
   the public site URL.
3. **Create a shop**: name (1–100) + slug (lowercase `a-z0-9-`, 1–40, no edge dash, not
   reserved). Default settings, status `active`. Optionally an owner email, invited in the same
   action; the shop is created even if the invite fails (`inviteFailed: true`, `inviteError` =
   `already_owner` | `owner_of_other_shop` | `not_allowed` | `unknown`).
4. **Shop detail** (`/shops/[id]`): the row above + owners (email, last sign-in, invite pending) +
   the custom domain with the DNS records to set.
5. **Status** `active` ↔ `inactive`. Inactive: the booking site 404s (`resolveShopByHost` only
   serves active shops), no reminders (`claim_due_reminders` skips the shop), the dashboard can
   show a banner (`OwnerShop.status`). Bookings are kept.
6. **Owners**:
   - _Invite_ an email. New email → the auth user is created without a password and an
     **invite link** is returned. Existing account that never finished an invite → a fresh invite
     link. Existing confirmed account → the membership is added and a **password link**
     (recovery) is returned only if it has no password, else `link: null`. Already an owner of
     this shop → `already_owner`. Owner of **another** shop → `owner_of_other_shop` (v1 rule:
     one shop per owner, because the dashboard has no shop switcher). A **platform admin**
     account → `not_allowed` (admins are never owners, and no owner flow may produce a link
     that sets an admin's password; the DB refuses their memberships too).
   - _Access link_ for an existing owner: invite link while the account is unconfirmed, else a
     password-reset (recovery) link. Platform admin → `not_allowed`.
   - _Remove_ an owner: deletes the membership only (the auth user stays). The last owner can't be
     removed (`last_owner`); atomic in SQL (`admin_remove_owner` locks the shop row).
   - **No email is ever sent (D-29).** The admin copies the link and sends it personally
     (WhatsApp, SMS, in person). Links are single-use and valid 24 h; a new link of the same kind
     replaces the old one.
7. **Owner side of a link** (dashboard host): `/auth/confirm?token_hash=…&type=invite|recovery`
   shows a "Continue" button; its POST verifies the token, signs the owner in and redirects to
   `/set-password` (opening the link alone never uses it up, D-32); the owner picks a password
   (8+ characters, ≤ 72 UTF-8 bytes) within **15 minutes** and is sent to `/`. A used, expired or
   malformed link → `/login?error=link_invalid`. A session that wasn't opened by a link in the
   last 15 minutes (e.g. a normal password login) gets `link_required`. A signed-in owner who
   knows their password changes it on the dashboard settings page instead (`changePasswordAction`,
   Milestone 7); a forgotten password still needs a reset link from the admin.
8. **Custom domain** per shop (one; e.g. `madmen.ge`):
   - _Set_: the input is normalized (`https://www.MadMen.ge/x` → `madmen.ge`); invalid inputs,
     IPs, `localhost`, single labels, raw non-ASCII (use punycode `xn--…`), and platform domains
     with all their subdomains (`ROOT_DOMAIN`, `vercel.app`, `vercel.com`, env
     `PLATFORM_DOMAINS`) → `invalid_domain`; used by another shop, or a parent / subdomain of
     another shop's domain (`madmen.ge` vs `book.madmen.ge`) → `domain_taken`. The domain and, for an
     apex, `www.{domain}` (308 redirect to the apex) are added to the hosting project; stored
     with status **pending**. A previous domain of the shop is removed from the provider.
   - _Check again_ (refresh): asks the provider; status becomes **verified** when the provider
     verified ownership and DNS points to it.
   - _Automatic re-check_: every reminder cron tick re-checks up to 3 verified / misconfigured
     domains not checked for 24 h (`refreshStaleDomains`); a verified domain that broke becomes
     `misconfigured` (`ALERT:` log). SMS cancel links use a custom domain only if it was checked
     within 3 days (SQL `claim_due_reminders`).
   - _Remove_: removes both names from the provider and clears all four columns.
   - Until **verified**, links use the slug URL (`https://{slug}.urigod.ge`): the "open booking
     site" links and the reminder SMS cancel links. The custom host itself already serves the shop
     as soon as it is stored (its DNS must point to us for a request to arrive at all).

Status meaning (`DomainStatus`): `pending` = setup not finished (DNS not set or not propagated,
ownership TXT missing); `verified` = working; `misconfigured` = it was verified and broke (DNS
changed). See `nextDomainStatus` below.

Errors: every action may return `unauthorized` (no admin session → UI goes to `/login`),
`invalid_input`, `not_found` (unknown shop / owner), `unknown` (logged). Extra codes per action are
in the table under Entry points. Copy keys: namespace `admin` in `messages/*.json` (see UI → Messages).

## Context

Milestone 6 of the brief: "admin. host. Create shops and owners, set slug, custom domain and
status. Custom domain provisioning via the Vercel domains API (HTTPS automatic)." Decisions:
D-29 (links instead of email), D-30 (service role after a `platform_admins` check, no admin RLS),
D-31 (domain provider, status rules, local simulation, background re-check), D-32 (links are
used up by a POST, not by opening them), D-33 (admins are never shop members). The
verified-domain rule for links comes from the M5 security review (finding 6); the M6 review
findings and their fixes are listed in docs/security.md ("M6 review").

## Technical details

### Files

| File                                                   | Role                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/admin-contract.ts`                            | **The contract** (types and error codes shared by UI and server).                                                                                                                                                                                                                                                            |
| `src/lib/slug.ts`                                      | `SLUG_RE`, `RESERVED_SLUGS` (mirror of SQL `is_reserved_slug`), `isReservedSlug`, `slugProblem(slug) → "invalid" \| "reserved" \| null`.                                                                                                                                                                                     |
| `src/lib/domain.ts`                                    | `normalizeCustomDomain(raw, rootDomain)`, `apexOf(domain)` (heuristic incl. `com.ge` etc.), `expectedDnsRecords(domain, apex, recommended?)`, `VERCEL_A_RECORD`, `VERCEL_CNAME_RECORD`.                                                                                                                                      |
| `src/server/admin/admin.ts`                            | `getSignedInAdmin()` (aal1 or aal2, React `cache`; MFA step only), `getPlatformAdmin()` (requires `aal2`), `getAdminMfaState()` (`enroll` / `challenge` / `done` / null), `requirePlatformAdmin()` (aal1 admin → redirect `/mfa`, else `/login`), `verifiedTotpFactorIds()`, `isAdminHost()`, `isPlatformAdminUser(userId)`. |
| `src/server/admin/mfa.ts`                              | `enrollAdminMfa()` (deletes unverified TOTP factors, then `mfa.enroll`), `verifyAdminMfa(admin, { factorId?, code })` (rate limit → factor pick → `mfa.challengeAndVerify`).                                                                                                                                                 |
| `src/server/admin/mfa-logic.ts`                        | Pure: `mfaVerifyInput` (Zod, 6 digits), `adminMfaStateFor(aal, hasVerifiedTotp)`, `pickVerifyFactor(factors, clientFactorId)`, `mfaQrDataUrl(qr)`.                                                                                                                                                                           |
| `src/app/admin/actions/mfa.ts`                         | `adminMfaEnrollAction()`, `adminMfaVerifyAction(input)` (through `adminMfaAction`).                                                                                                                                                                                                                                          |
| `src/server/admin/action.ts`                           | `adminAction(name, schema, raw, run)`: aal2 admin check → Zod → run → log `[admin <name>]` + `unknown` → `revalidatePath("/admin", "layout")`. `adminMfaAction`: same but accepts an aal1 **or** aal2 admin and doesn't revalidate; only for the MFA actions.                                                                |
| `src/server/admin/auth.ts`                             | `adminSignIn(raw)`, `adminSignOut()`.                                                                                                                                                                                                                                                                                        |
| `src/server/admin/schemas.ts`                          | Zod: `createShopInput`, `shopIdInput`, `setShopStatusInput`, `inviteOwnerInput`, `ownerRefInput`, `setCustomDomainInput`.                                                                                                                                                                                                    |
| `src/server/admin/rows.ts`                             | `ShopRow`, `SHOP_ROW_COLUMNS`, `OwnerRow`, `fetchShopOwners(shopId \| null)`, `adminUrls()` (app URL + site URL builder from the admin's Host).                                                                                                                                                                              |
| `src/server/admin/shops.ts`                            | Loaders `listShops()`, `getShopDetail(id)`; `storedDomainInfo(row)`; mutations `createShop`, `setShopStatus`.                                                                                                                                                                                                                |
| `src/server/admin/owners.ts`                           | `inviteOwner(shopId, email, now?)`, `ownerAccessLink(shopId, userId, now?)`, `removeOwner(shopId, userId)` (RPC `admin_remove_owner`).                                                                                                                                                                                       |
| `src/server/admin/invite-decision.ts`                  | Pure: `inviteDecision(userByEmail \| null, shopId)` → new / existing / refuse (`not_allowed`, `already_owner`, `owner_of_other_shop`).                                                                                                                                                                                       |
| `src/server/admin/invite-link.ts`                      | Pure: `buildInviteLink({ appUrl, hashedToken, type, now })`, `INVITE_LINK_TTL_MS` (24 h, mirrors `otp_expiry`), `emailSchema`, `normalizeEmail`.                                                                                                                                                                             |
| `src/server/admin/domains.ts`                          | `setCustomDomain`, `refreshDomain`, `removeCustomDomain`.                                                                                                                                                                                                                                                                    |
| `src/server/domains/types.ts`                          | `DomainProvider` interface, `ProviderDomainState`, `DomainProviderError(code, message)`.                                                                                                                                                                                                                                     |
| `src/server/domains/vercel.ts`                         | `VercelDomainProvider` (fetch, no SDK).                                                                                                                                                                                                                                                                                      |
| `src/server/domains/local.ts`                          | `LocalDomainProvider` (development simulation).                                                                                                                                                                                                                                                                              |
| `src/server/domains/status.ts`                         | Pure: `nextDomainStatus(previous, { verified, misconfigured })`.                                                                                                                                                                                                                                                             |
| `src/server/domains/index.ts`                          | `domainProviderFor(env)`, `getDomainProvider()`.                                                                                                                                                                                                                                                                             |
| `src/server/domains/refresh-stale.ts`                  | `refreshStaleDomains(now?, { limit, budgetMs, perDomainTimeoutMs }, deps?)`, `STALE_DOMAIN_AGE_MS` (24 h); called by `src/app/api/cron/reminders/route.ts`.                                                                                                                                                                  |
| `src/server/dashboard/link-session.ts`                 | Pure: `isFreshLinkSession(amr, nowSec)`, `LINK_SESSION_MAX_AGE_SEC` (15 min).                                                                                                                                                                                                                                                |
| `src/server/dashboard/site-url.ts`                     | `shopSiteUrl(shop{slug, customDomain, domainStatus}, env)` (custom domain only when verified), `dashboardAppUrl(env)`.                                                                                                                                                                                                       |
| `src/server/dashboard/auth.ts`                         | `passwordSignIn(raw, { name, scope, rules, authorize, denied })`, shared by owner `signIn` and `adminSignIn`.                                                                                                                                                                                                                |
| `src/server/dashboard/password.ts`                     | `readConfirmLink(params)` (GET: validate only), `confirmEmailLink(params)` (POST: verifyOtp), `setPassword(raw, now?)`.                                                                                                                                                                                                      |
| `src/app/admin/actions/{auth,shops,owners,domains}.ts` | `"use server"` wrappers, one per contract action.                                                                                                                                                                                                                                                                            |
| `src/app/dashboard/auth/confirm/page.tsx`              | Confirm page: GET validates the query only (`readConfirmLink`) and shows a "Continue" button (`ConfirmLinkForm`); `referrer: no-referrer`, `noindex`.                                                                                                                                                                        |
| `src/app/dashboard/actions/password.ts`                | `confirmLinkAction(formData)` (POST of the confirm page), `setPasswordAction`.                                                                                                                                                                                                                                               |
| `src/server/rate-limit-rules.ts`                       | `adminSignInRules`, `adminMfaRules`, `setPasswordRules`.                                                                                                                                                                                                                                                                     |

### Entry points

Page loaders (Server Components; each calls `requirePlatformAdmin()` itself):

| Loader                   | Returns                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `listShops()`            | `AdminShopRow[]`, newest first                                         |
| `getShopDetail(id)`      | `AdminShopDetail \| null` (→ `notFound()`); a malformed id is `null`   |
| `requirePlatformAdmin()` | `{ userId, email }` (aal2), or redirect `/mfa` (aal1 admin) / `/login` |
| `getAdminMfaState()`     | `"enroll" \| "challenge" \| "done" \| null` (for the `/mfa` page)      |

`getShopDetail` builds `domain: DomainInfo` from the **stored** columns without calling the
provider (fast page loads, and the local simulation's refresh counter isn't touched): records =
`provider.expectedRecords(domain)` (A/CNAME) unless verified (then `[]`). Ownership TXT records
(Vercel, only when the domain is used in another Vercel account) are only in the `DomainInfo`
returned by set/refresh; their hint is stored in `custom_domain_message`.
`owners[].invitedPending` = `!password_set` (from `admin_shop_owners`).

Server Actions (admin host):

| Action                                          | Success data                                                 | Extra errors                                                               |
| ----------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `adminSignInAction({ email, password })`        | –                                                            | `invalid_credentials`, `rate_limited`, `not_admin`                         |
| `adminSignOutAction()`                          | redirects `/login`                                           | –                                                                          |
| `createShopAction({ name, slug, ownerEmail? })` | `CreateShopResult { id, invite, inviteFailed, inviteError }` | `slug_taken`, `slug_reserved`                                              |
| `setShopStatusAction({ shopId, status })`       | –                                                            | –                                                                          |
| `inviteOwnerAction({ shopId, email })`          | `InviteLink`                                                 | `already_owner`, `owner_of_other_shop`, `not_allowed`                      |
| `ownerAccessLinkAction({ shopId, userId })`     | `InviteLink`                                                 | `not_allowed`                                                              |
| `removeOwnerAction({ shopId, userId })`         | –                                                            | `last_owner`                                                               |
| `setCustomDomainAction({ shopId, domain })`     | `DomainInfo`                                                 | `invalid_domain`, `domain_taken`, `provider_unavailable`, `provider_error` |
| `refreshDomainAction({ shopId })`               | `DomainInfo`                                                 | same (`not_found` when the shop has no domain)                             |
| `removeCustomDomainAction({ shopId })`          | –                                                            | `provider_unavailable`, `provider_error` (no domain → ok)                  |

Dashboard host:

| Entry                                                  | Result                                                                                                            |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GET /auth/confirm?token_hash=…&type=invite\|recovery` | page with a "Continue" button (token not used); malformed → `/login?error=link_invalid`                           |
| `confirmLinkAction(formData{token_hash, type})`        | redirect `/set-password` (session cookies set) or `/login?error=link_invalid`                                     |
| `setPasswordAction({ password })`                      | `ActionResult<void, "no_shop" \| "rate_limited" \| "weak_password" \| "link_required">`; on ok the UI goes to `/` |

`SetPasswordInput`, `SetPasswordError`, `PASSWORD_MIN_LENGTH` (8) and `PASSWORD_MAX_BYTES` (72)
are in `src/lib/dashboard-contract.ts`. `unauthorized` = no session (link not opened or expired
session); `invalid_input` = length/bytes; `weak_password` = GoTrue rejected it; `link_required`
= the session wasn't opened by an invite / reset link in the last 15 minutes; GoTrue
`same_password` counts as success.

SQL used: `admin_shop_overview()`, `admin_shop_owners(p_shop_id)`, `admin_user_by_email(p_email)`,
`admin_remove_owner(p_shop_id, p_user_id)` (all service role only), tables `shops`,
`shop_members`, `platform_admins`; GoTrue admin API `generateLink`, `getUserById`; `verifyOtp`,
`updateUser`. Schema: `20261209000001_admin.sql`, `20261209000002_admin_hardening.sql` (see
data-model.md).

### Data flow

**Admin auth.** Proxy refreshes the session on the admin host (same code as the app host,
`src/proxy.ts`, confirmed) → page calls `requirePlatformAdmin()` / action runs `adminAction` →
`getPlatformAdmin()`: request Host must classify as `admin` → `userDb().auth.getClaims()`
(verified JWT) → claim `aal` must be `aal2` → `platform_admins` row via `adminDb()`
(`getSignedInAdmin()` does the same checks but accepts `aal1` too; only the MFA step uses it).
Then everything uses `adminDb()`; every
shop id from the client is looked up first (`not_found` if unknown), and every owner id is
checked against `shop_members` of that shop.

**Sign-in.** `passwordSignIn` (shared with the owner sign-in): Zod → `adminSignInRules` → GoTrue
`signInWithPassword` on the cookie-writing client → `isPlatformAdminUser` → else `signOut` +
`not_admin`. `adminSignIn` refuses (`unauthorized`) when not on the admin host. The new
session is `aal1`, so the login form navigates to `/mfa` (admin pages would redirect there
anyway).

### Admin MFA (TOTP, Milestone 7)

Contract: `src/lib/pilot-contract.ts`. Supabase Auth TOTP, enabled in `supabase/config.jsonc`
(`auth.mfa.totp.enroll_enabled` / `verify_enabled` = true). **In production enable TOTP in the
Supabase dashboard (Authentication → Multi-Factor) before deploying**, else every admin action
fails with `unknown` (GoTrue `mfa_totp_enroll_not_enabled` / `mfa_totp_verify_not_enabled`,
logged as `[admin mfaEnroll] failed` / `[admin mfaVerify] failed`).

- **State** (`getAdminMfaState()`): no admin session → `null` (→ `/login`); `aal2` →
  `"done"` (→ `/`); `aal1` → `"challenge"` if the user has a verified TOTP factor
  (`auth.mfa.listFactors()`, which calls GoTrue `getUser`), else `"enroll"`.
- **Enroll** (`adminMfaEnrollAction` → `enrollAdminMfa(admin)` → `ActionResult<MfaEnrollment,
MfaEnrollError>`): `adminMfaEnrollRules` (user `admin-mfa-enroll:15m:user:{userId}` 5 / 15 min)
  → `rate_limited`; verified TOTP factor exists → `already_enrolled`. Otherwise every **unverified** TOTP factor of the caller is deleted first
  (abandoned enrollments: GoTrue refuses a second factor with the same friendly name,
  `mfa_factor_name_conflict`, verified locally), then `mfa.enroll({ factorType: "totp",
friendlyName: "Urigod admin", issuer: "Urigod" })`. Returns `{ factorId, qrCode, secret }`;
  `qrCode` is re-encoded by `mfaQrDataUrl` (supabase-js returns the raw SVG after
  `data:image/svg+xml;utf-8,`, which breaks in `<img src>` on `#`). The secret and QR code are
  never logged.
- **Verify** (`adminMfaVerifyAction({ factorId?, code })` → `verifyAdminMfa`): Zod
  `mfaVerifyInput` (code exactly 6 ASCII digits after trimming; factorId an optional uuid) →
  `adminMfaRules` (IP `admin-mfa:15m:{ipKey}` 20 / 15 min → user `admin-mfa:15m:user:{userId}`
  5 / 15 min, every attempt counts) → `rate_limited` → factor (`pickVerifyFactor`): if the caller
  has a verified TOTP factor, only verified factors count (the client's id if it is one of them,
  else the first verified one; a client-sent **unverified** id is ignored, M7 review finding 4);
  without one, the client's id if it is one of the caller's own unverified TOTP factors; none →
  `invalid_code` → `mfa.challengeAndVerify` on the cookie-writing
  `userDb()` client. `@supabase/ssr` writes the new `aal2` session cookies on
  `MFA_CHALLENGE_VERIFIED`. GoTrue `mfa_verification_failed` / `mfa_challenge_expired` /
  `mfa_verification_rejected` / `mfa_factor_not_found` → `invalid_code`; 429 → `rate_limited`;
  anything else → `unknown` + log. After success, the caller's remaining unverified TOTP factors
  are unenrolled (best effort, logged as `[admin mfaVerify.cleanup] failed`). Verifying a factor
  signs the user's other sessions out (GoTrue).
- **Wrapper** `adminMfaAction` (`src/server/admin/action.ts`): admin host + verified JWT with
  `aal1` or `aal2` + `platform_admins` row (`getSignedInAdmin`) → else `unauthorized`; Zod →
  `invalid_input`; unexpected errors → `unknown`.
- **Seed admin**: has no factor in a fresh DB, so the first local login goes to enrollment.
- **First-enrollment trust window** (M7 review): until the admin has a verified factor, anyone
  with the password can enroll their own. Enroll right after creating the admin, from a trusted
  device. Then, and from time to time (a stolen `aal2` session could add a second factor, up to
  `max_enrolled_factors` = 10), check in the SQL editor:

  ```sql
  select id, friendly_name, status, created_at from auth.mfa_factors
  where user_id = (select id from auth.users where email = 'admin@example.ge');
  -- expect exactly 1 row, status 'verified'
  ```

  Any extra row: delete it and the admin's `auth.sessions` rows (below), then change the password.

- **Lost phone / reset the factor** (no self-service recovery in the pilot; one admin): in the
  Supabase SQL editor (runs as `postgres`):

  ```sql
  delete from auth.mfa_factors
  where user_id = (select id from auth.users where email = 'admin@example.ge');
  ```

  The admin then signs in with the password and enrolls a new authenticator. Existing `aal2`
  sessions stay valid until they expire, so also sign the admin out everywhere if the phone was
  stolen: `delete from auth.sessions where user_id = …;` (same SQL editor).

**Invite.** `inviteOwner`: shop exists → `admin_user_by_email(email)` → `inviteDecision`:
platform admin → `not_allowed`; owner of this shop → `already_owner`; owner of another shop →
`owner_of_other_shop`; unknown email → `generateLink({ type: "invite", email })` (creates the
user, sends nothing) + membership + invite link; existing shopless account → upsert
`shop_members (user_id, shop_id, role 'owner')` (a DB `platform_admin_not_allowed` →
`not_allowed`) → with a password `link: null`, else `generateLink("invite")`, falling back to
`"recovery"` only on GoTrue error code `email_exists` (confirmed account). No token is generated
unless its link is returned. The link: `buildInviteLink`:
`{appUrl}/auth/confirm?token_hash={properties.hashed_token}&type={type}`,
`expiresAt = now + 24 h`. `appUrl = dashboardAppUrl(...)`: `https://app.{ROOT_DOMAIN}` in
production, `http://app.{ROOT_DOMAIN}:{port of the admin's Host, else APP_PORT}` in development.
The GoTrue `action_link` (implicit flow, tokens in the URL fragment) is never used.

**Confirm.** Proxy rewrites `app.{root}/auth/confirm` → `/dashboard/auth/confirm`. GET (page):
`readConfirmLink` validates the query only (Zod: `token_hash` `[A-Za-z0-9_-]{8,256}`, `type`
invite|recovery only) and renders the button. POST (`confirmLinkAction`): `confirmEmailLink` →
`userDb().auth.verifyOtp({ token_hash, type })` → session cookies on the Server Action response
→ redirect `/set-password`. Failures log only the GoTrue error code. GoTrue records `amr`
method `otp` for both link types (verified locally).

**Set password.** `setPassword`: Zod → `getClaims` (`unauthorized`) → `isFreshLinkSession(amr,
now)` (method `otp` / `recovery` / `invite`, ≤ 15 min old, else `link_required`) → platform admin?
sign out + `no_shop` → owner membership via RLS (else sign out + `no_shop`) → `setPasswordRules`
(10 / user / hour) → `auth.updateUser({ password })`.

**Domains.** `setCustomDomain`: `normalizeCustomDomain` → shop → same domain as stored? → treated
as refresh → another shop has it, a parent of it or a subdomain of it (`overlapsOtherShop`:
`in (domain, parents)` + `like '%.domain'`)? `domain_taken` → `getDomainProvider().add(domain)` → `update
shops set custom_domain, status 'pending', checked_at, message where id = … and custom_domain is
(previous)` (23505 → `domain_taken`, 23514 → `invalid_domain`; 0 rows → `not_found`, changed
concurrently) → best-effort `provider.remove(previous)`. `refreshDomain`: `provider.get` →
`nextDomainStatus(previous, state)` → update guarded by `custom_domain = domain`.
`removeCustomDomain`: `provider.remove` (a provider error leaves the columns, retry) → clear
`custom_domain`, `_status`, `_checked_at`, `_message` together.

`nextDomainStatus`: verified + DNS configured → `verified`; otherwise `misconfigured` if the
previous status was `verified`/`misconfigured`, else `pending`. A fresh add is always `pending`.
Messages are cut to 300 chars (CHECK `shops_custom_domain_message_len`).

### Domain providers (`src/server/domains/`)

`DomainProvider { name; add(domain); get(domain); remove(domain); expectedRecords(domain) }`;
`ProviderDomainState { verified, misconfigured, records: DnsRecord[], message }`.
`expectedRecords` was added to the interface (pure, no I/O) for page loads.

Selection (`domainProviderFor(env)`): `VERCEL_TOKEN` + `VERCEL_PROJECT_ID` → Vercel (any
environment; `VERCEL_TEAM_ID` optional); neither set and not production → Local; otherwise
(production without both, or only one of them set) → `provider_unavailable`. The env schema never
fails on these variables.

**VercelDomainProvider** (REST, `Authorization: Bearer`, `?teamId=` when set, 8 s timeout per
request via `AbortSignal.timeout`, `cache: "no-store"`):

| Step   | Call                                                                                                                                                                                                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| add    | `POST /v10/projects/{projectId}/domains {name}`; if the response's `apexName === name`: `POST … {name: "www.{name}", redirect: name, redirectStatusCode: 308}`; then `get`                                                                                                          |
| get    | `GET /v9/projects/{projectId}/domains/{name}` (404 → "not on the hosting project" state); if `verified` is false, `POST /v9/projects/{projectId}/domains/{name}/verify` (failure ignored); `GET /v6/domains/{name}/config` (`misconfigured`, `recommendedIPv4`, `recommendedCNAME`) |
| remove | `DELETE /v9/projects/{projectId}/domains/www.{name}`, then `…/{name}`; 404 ignored                                                                                                                                                                                                  |

A `409` on add is re-checked with `GET`: when the name is already on **our** project it counts as
success (idempotent retries), otherwise `domain_taken`. If the www alias is taken, the apex is
deleted again (best effort) and `domain_taken` is returned. Error mapping: 401/403 and 404 on a
project call → `provider_unavailable` (bad token / project id); 409 → `domain_taken`; 400
`invalid_domain` → `invalid_domain`; network errors, timeouts, 429, 5xx → `provider_error`.
Messages never contain the token. Records: apex → `A @ 76.76.21.21` + `CNAME www
cname.vercel-dns.com`, subdomain → `CNAME {label} cname.vercel-dns.com` (Vercel's recommended
values from the config call win when present), plus `TXT _vercel …` from `verification[]` while
unverified. The defaults are Vercel's documented values; the current Vercel docs could not be
checked from this session, so verify the endpoint versions and the `recommended*` fields against
the Vercel API reference before the first production use.

**LocalDomainProvider** (development, a **simulation**: no DNS, no network): add → pending;
first refresh → pending; second refresh and later → verified; remove → forgotten. Domains whose
first label is `taken` / `fail` (`taken.test`, `fail.test`) throw `domain_taken` /
`provider_error`, to try the UI's error states. Counters live on `globalThis` (survive hot
reload; a restart just needs two more refreshes).

### Limits and security

- Admin check on every page and action (host + verified JWT with `aal2` + `platform_admins`),
  then service role. The MFA actions accept `aal1` (`adminMfaAction`). TOTP verify:
  `adminMfaRules` IP 20 / 15 min → user 5 / 15 min. Admin sign-in: `adminSignInRules` IP `admin-login:15m:{ipKey}` 10 / 15 min → email
  `admin-login:1h:email:{email}` 5 / h (separate from owner buckets). Set password:
  `password:set:1h:user:{userId}` 10 / h.
- Invite links: single-use, 24 h (`otp_expiry` 86400), shown only in the action result to the
  admin, never logged (logs are `[admin <action>] failed` with message + code only).
- See docs/security.md "Super admin" for the full model.

## UI

Admin host `admin.{root}` (internal tree `src/app/admin/`). Mobile first (checked at 360×740) and
laid out for a laptop (table from `lg`). Same visual language and helpers as the owner dashboard
(`src/components/dashboard/ui.tsx`, `useAction`, `PageHeader`/`PageTitle`, `LoginForm`); no UI
dependency added. Every tap target ≥ 44 px.

### Routes

| Browser path  | File                                              | Loader / action                                                                                            |
| ------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `/login`      | `src/app/admin/login/page.tsx`                    | `getAdminMfaState()`: `done` → `/`, `enroll`/`challenge` → `/mfa`; `LoginForm redirectTo="/mfa"`           |
| `/mfa`        | `src/app/admin/mfa/page.tsx`                      | see "MFA page and job banner (Milestone 7 UI)" below                                                       |
| (shell)       | `src/app/admin/(app)/layout.tsx`                  | `requirePlatformAdmin()`; title "Urigod admin", nav, email (lg), language, sign out (`adminSignOutAction`) |
| `/`           | `src/app/admin/(app)/page.tsx`                    | `listShops()` → `ShopsOverview`; "+ New shop"                                                              |
| `/shops/new`  | `src/app/admin/(app)/shops/new/page.tsx`          | `slugSiteUrlPattern()` → `CreateShopForm`                                                                  |
| `/shops/[id]` | `src/app/admin/(app)/shops/[id]/page.tsx`         | `getShopDetail(id)` (null → `notFound()`) + `slugSiteUrlPattern()`                                         |
| states        | `(app)/loading.tsx`, `error.tsx`, `not-found.tsx` | skeleton; `admin.common.pageError` + retry; "not found" + back to shops                                    |

`(app)` is a route group so `/login` has no shell. The M1 placeholder `src/app/admin/page.tsx` was
removed. `slugSiteUrlPattern()` (src/server/admin/shops.ts) returns the slug URL with a `{slug}`
placeholder (e.g. `http://{slug}.localhost:3000`), used for the live preview under the slug
field and the "slug address" link on the detail page.

### Behaviour

- **Login**: shared `LoginForm` (now takes `signIn` + `errorNamespace` props). Errors from
  `admin.errors`: `invalid_credentials`, `rate_limited`, `not_admin`, `invalid_input`, `network`.
- **Overview**: filter buttons all / active / inactive with counts, search (name, slug, custom
  domain), both client-side. Phones/tablets: cards (name + status, slug, domain + status badge,
  owner emails or "No owner", "Bookings: total · 30 days · upcoming", site link). `lg+`: table
  with the same columns and right-aligned counts. Empty states: no shops at all
  (`admin.shops.emptyAll`) and nothing matching (`emptyFiltered`).
- **New shop**: name → slug suggested by `suggestSlug(name)` (src/lib/slug.ts: Georgian →
  Latin, Mtavruli folded, accents dropped, non-alphanumerics → `-`, ≤ 40) until the admin edits
  the slug (clearing it re-enables the suggestion). Live check with `slugProblem` →
  `create.slugInvalid` / `slugReserved`; server `slug_taken` / `slug_reserved` show under the
  field. Optional owner email (basic format check; server validates). On success →
  `router.push("/shops/{id}")`; the invite result is handed over **in memory only**
  (`src/components/admin/pending-invite.ts`, a module variable; never URL/localStorage) and shown
  once by `OwnersSection`. `inviteFailed` → alert `owners.createInviteFailed` + the reason from
  `inviteError` (unless `unknown`), and the email is prefilled in the invite form.
- **Shop detail**: header card with status badge + Deactivate/Activate (`ShopStatusControl`:
  `ConfirmDialog` listing the effects: site "not found", no reminder SMS, owner still signs in
  and sees a notice, nothing deleted), inactive note, booking-site link (custom domain once
  verified), slug address (only when different), slug, created date, booking counts.
- **Owners** (`OwnersSection`): list with email, last sign-in (Tbilisi time) or "never", badge
  "Invited – password not set" (`invitedPending`); "Access link" (`ownerAccessLinkAction`, error
  shown on that row) and "Remove" (`ConfirmDialog`; disabled with a hint when only one owner is
  left; `last_owner` still mapped). Invite form (`inviteOwnerAction`): `already_owner`,
  `owner_of_other_shop`, `not_allowed` under the field, others as an alert. Any link →
  `InviteLinkPanel`: kind title (invite / password reset), email, read-only field + Copy
  (`navigator.clipboard`; on failure the field is selected and the button says "Copy
  manually"), "Works until …", guidance (send it yourself as plain text; single use, 24 h, a new
  link replaces the old; if the owner sees "used or expired", make a new one), Close.
  `link: null` → note that the account already has a password. Removing an owner closes a
  panel showing that owner's link.
- **Custom domain** (`DomainSection`): none → form (`setCustomDomainAction`; `invalid_domain` /
  `domain_taken` under the field, `provider_unavailable` / `provider_error` / others as an
  alert). Set → domain + status badge, plain-language status text (`domain.explain.*`), last
  check, provider message (English, `lang="en"`), and while not verified: 3 steps (registrar →
  DNS settings, add records, check again), records as cards on phones (type, name, value, each
  with Copy) / a table from `md`, propagation note. "Check again" (`refreshDomainAction`, status
  "Checked") and "Remove domain" (`ConfirmDialog`: site stays at the slug address, delete DNS
  records too). The latest set/refresh result is preferred over page data (only it carries
  ownership TXT records).
- `useAction` handles pending state, `unauthorized` → `/login`, thrown action → `network`;
  Server Actions revalidate `/admin` so the page re-renders in the same round trip.

### MFA page and job banner (Milestone 7 UI)

**`/mfa`** (`src/app/admin/mfa/page.tsx`, outside `(app)` like `/login`, `AuthScreen` frame):
`getAdminMfaState()` → `"done"` → `redirect("/")`, `null` → `redirect("/login")`, else renders
`MfaForm initialMode={state}` (`src/components/admin/MfaForm.tsx`) + a sign-out button
(`adminSignOutAction`). Title/subtitle: `admin.mfa.enrollTitle/enrollSubtitle` or
`challengeTitle/challengeSubtitle`.

- **Enroll**: intro (`enrollIntro`: needs Google / Microsoft Authenticator or similar) → "Start"
  (`adminMfaEnrollAction`, spinner `starting`) → step 1: QR `<img src={qrCode}>` (SVG data URL
  from the server, 192 px, no QR library) + the secret in monospace, grouped by 4 (`ABCD EFGH …`,
  `select-all`) with `CopyButton` (copies the raw secret) → step 2: code form with
  `factorId`. `already_enrolled` → info alert + switch to the challenge + `router.refresh()`
  (server title follows).
- **Challenge**: just the code form (`adminMfaVerifyAction({ code })`).
- **Code form**: `inputMode="numeric"`, `autocomplete="one-time-code"`, digits only, max 6,
  autofocus, large monospace. Fewer than 6 digits → `admin.mfa.codeInvalid` (no request).
  `invalid_code` → alert + field cleared and refocused; `rate_limited`, `invalid_input`,
  `unknown`, `network` → `admin.errors.*`; `unauthorized` → `/login` (`useAction`). Success →
  `router.replace("/")` + `refresh()`.
- Messages: `admin.mfa.*` (metaTitle, enrollTitle, enrollSubtitle, enrollIntro, start, starting,
  step1, qrAlt, secretLabel, copySecret, step2, challengeTitle, challengeSubtitle, code,
  codeInvalid, verify, verifying, signOut), `admin.errors.invalid_code`,
  `admin.errors.already_enrolled`.

**Stale reminder job banner** (`StaleJobBanner` in `src/app/admin/(app)/layout.tsx`, under the
header on every admin page): `getJobHealth(new Date())`; `stale` → red `role="alert"` strip
`admin.heartbeat.stale` with `{last}` = `lastOkAt` as "7 Dec, 21:40" in `Asia/Tbilisi`, or
`admin.heartbeat.never`. If `getJobHealth` throws: `console.error("[admin heartbeat banner] …")`
and no banner (the admin must still render).

Verified 2026-12-07 (360×740, ka + en, local Supabase): `/login` → `/mfa` enroll; QR + grouped
secret; wrong code → `invalid_code`; a code computed from the secret (RFC 6238) → overview; sign
out → sign in → challenge; "12" → `codeInvalid`; right code → `/`; `/mfa` at aal2 → `/`; aal1
`/login` → `/mfa`. Banner: `last_ok_at` set back 2 h → banner (21:40 Tbilisi), restored → gone.
The test factor was deleted afterwards (the seed admin enrolls again on first sign-in).

### Owner side (dashboard host)

`/auth/confirm` (page + `confirmLinkAction`), `/set-password` and the `/login?error=link_invalid`
message are documented in shop-dashboard.md (UI → Routes) since they live in the dashboard tree.

### Components (`src/components/admin/`)

| File                    | Role                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `AdminNav.tsx`          | Nav (one item "Shops", active on `/` and `/shops/*`).                               |
| `ShopsOverview.tsx`     | Filter, search, cards / table.                                                      |
| `CreateShopForm.tsx`    | Create form, slug suggestion + live check, hands the invite to `pending-invite.ts`. |
| `ShopHeader.tsx`        | Detail header card (status, links, counts).                                         |
| `ShopStatusControl.tsx` | Activate / deactivate with confirmation.                                            |
| `OwnersSection.tsx`     | Owners list, invite form, access link, remove, invite panel.                        |
| `InviteLinkPanel.tsx`   | One-time link display (copy, expiry, guidance).                                     |
| `DomainSection.tsx`     | Custom domain form / status / DNS records / check / remove.                         |
| `ConfirmDialog.tsx`     | Native `<dialog>` confirmation (bottom sheet on phones), error shown inside.        |
| `CopyButton.tsx`        | Clipboard copy with "Copied" / "Copy manually" (+ `selectOnFailId`).                |
| `badges.tsx`            | `ShopStatusBadge`, `DomainStatusBadge`, `PendingInviteBadge`.                       |
| `pending-invite.ts`     | In-memory hand-over of the create-shop invite result (`set` / `peek` / `clear`).    |

Shared changes: `src/components/dashboard/LoginForm.tsx` (props `signIn`, `errorNamespace`),
`useErrorText(namespace = "dashboard.errors" | "admin.errors")` in `useAction.ts`,
`src/components/dashboard/AuthScreen.tsx` (signed-out page frame used by both logins,
`/auth/confirm`, `/set-password`).

### Messages (namespace `admin` in `messages/{ka,en}.json`)

`admin.title`, `signOut`, `nav.*`, `login.*`, `common.*` (cancel, copy, copied, copyFailed,
loading, pageError, retry, notFound*, toShops), `errors.*` (every code of the contract:
`unauthorized`, `invalid_input`, `not_found`, `unknown`, `network`, `invalid_credentials`,
`rate_limited`, `not_admin`, `slug_taken`, `slug_reserved`, `already_owner`,
`owner_of_other_shop`, `not_allowed`, `last_owner`, `invalid_domain`, `domain_taken`,
`provider_unavailable`, `provider_error`), `status.*`, `domainStatus.*`, `shops.*`, `create.*`,
`detail.*`, `statusControl.*`, `owners.*`, `invite.*`, `domain.*` (incl. `explain.{pending,
verified,misconfigured}`).

### Verified in the browser (2026-12-06, `next dev` + local Supabase, 360×740 and desktop, ka + en)

Admin login (wrong password → `invalid_credentials`; seed admin → `/`); overview counts equal a
direct SQL count for `demo` (11 / 3 / 8); search with no match → empty state; create "Test
Salon" (Georgian name → `chaghara-barbershopi` suggestion, `admin` → reserved message, slug
preview URL) with `newowner@demo.test` → detail page with the invite panel; Copy (clipboard is
denied inside the preview pane → "Copy manually" fallback; works in a normal browser on
`*.localhost`); a plain `curl` GET of the link (WhatsApp user agent) → 200, `Cache-Control:
no-store`, `<meta name="referrer" content="no-referrer">`, token still unused in
`auth.users`; Continue → `/set-password` (mismatch and too-short errors) → saved → Test Salon
dashboard; reusing the link while signed out → `/login?error=link_invalid` message; "Access
link" → password reset link → confirm page "Reset your password" → set password → dashboard;
`already_owner`, `owner_of_other_shop` (owner@demo.test), `not_allowed` (admin@urigod.test);
invite second owner (pending badge) → remove (confirm); deactivate → `test-salon.localhost`
404 → activate → 200; domain `shop.localhost` → `invalid_domain`; `https://www.Test-Salon.ge/`
→ `test-salon.ge` pending with A + CNAME records → check again (pending) → check again
(verified) → booking-site link `https://test-salon.ge`, overview badge "verified" → remove →
all four columns NULL; stale (password) session on `/set-password` → `link_required` message;
admin sign out → `/login`. No console errors. The test shop and both test users were deleted
afterwards.

### Known UI gaps

- Signed-in owner + used link → `/login?error=link_invalid` redirects to `/` (the old session
  wins), so the message isn't shown; harmless.
- The overview has no pagination (fine for tens of shops).
- Dates show day + month without year (shared booking formatter).

## Tests and verification

Unit tests (Vitest): `src/lib/slug.test.ts` (format, every reserved name, list equals the SQL
list), `src/lib/domain.test.ts` (normalization, punycode, root/subdomains, IPs, localhost, junk,
apex, DNS records), `src/server/domains/vercel.test.ts` (fake fetch: apex + www 308, subdomain,
idempotent 409, `domain_taken`, www rollback, 401/403/404/429/5xx/400 mapping, network error,
timeout without token leak, TXT challenge + verify call, verify success, domain gone, remove
order and 404s), `src/server/domains/local.test.ts`, `src/server/domains/status.test.ts`,
`src/server/domains/index.test.ts` (provider selection), `src/server/admin/invite-link.test.ts`,
`src/server/admin/schemas.test.ts`, `src/server/dashboard/site-url.test.ts` (verified rule,
`dashboardAppUrl`), `src/server/dashboard/schemas.test.ts` (`setPasswordInput` incl. Georgian
3-byte chars, `confirmLinkQuery`), `src/server/env.test.ts` (Vercel vars never fail),
`src/server/rate-limit-rules.test.ts` (incl. `adminMfaRules`). Milestone 7:
`src/server/admin/mfa-logic.test.ts` (state per `aal`, factor pick incl. foreign / phone factor
ids and the unverified-id rule of review finding 4, QR re-encoding, 6-digit code). M6 review: `src/server/admin/invite-decision.test.ts`
(admin refused first, already / other-shop owner, existing account with / without password),
`src/server/dashboard/link-session.test.ts` (`amr` methods, 15-minute window, clock skew,
garbage), `src/server/domains/refresh-stale.test.ts` (staleness cutoff, limit, status change +
ALERT, no provider, provider error per domain, per-domain timeout, time budget, load failure),
`src/lib/domain.test.ts` (vercel.app / vercel.com / `PLATFORM_DOMAINS` blocklist,
`parentDomains`), `src/server/env.test.ts` (`PLATFORM_DOMAINS` parsing), `src/lib/slug.test.ts`
(32 reserved names, equal to the SQL list).

Smoke test 2026-12-06 against `next dev` + local Supabase (all Server Actions called over HTTP
through a temporary page, since removed; 48/48 checks passed; test shops/users and
rate-limit rows deleted afterwards): unauthorized without session; owner on admin → `not_admin`
with no cookie left; wrong password; admin sign-in; `slug_reserved` / `slug_taken` /
`invalid_input`; create shop + invite (uppercase/space email normalized); confirm → 303
`/set-password` with session cookie and `Cache-Control: private, no-store`; reused link and
garbage link → `link_invalid`; short password → `invalid_input`; set password; new owner signs
in to the dashboard and `/` renders; `already_owner`; existing owner with password → `link:
null`; recovery link → confirm → reset → old password rejected, new one works; never-confirmed
owner → invite link; remove owner, `last_owner`; status inactive → shop site 404, back to
active; domain `invalid_domain` (root subdomain, IP), simulated `domain_taken`, refresh without
domain → `not_found`, set (`https://WWW.x.test/path` → `x.test`, pending, 2 records), same domain
on another shop → `domain_taken`, refresh → pending → verified (records empty, stored), remove →
all four columns null, remove again ok; after sign-out → `unauthorized`. The admin's own rate
limit (email 5/h) tripped during repeated runs, as designed. (That run used the first,
GET-verifying confirm route; the confirm step is now a page + POST.)

Smoke test after the M6 review fixes (2026-12-06, migration `20261209000002_admin_hardening.sql`
applied; 26/26 checks passed, test data removed): create shop with the demo owner's email → shop
created, `inviteError: owner_of_other_shop`; invite the platform admin (mixed case) →
`not_allowed`; invite another shop's owner → `owner_of_other_shop`; `already_owner`; existing
shopless account with a password → `link: null`; DB insert of an admin membership →
`platform_admin_not_allowed`; confirm POST (`confirmLinkAction`, plain form POST) → 303
`/set-password` with session (amr `[{"method":"otp"}]`); set password ok; password sign-in (amr
`password`) → set password → `link_required`; recovery link → confirm (amr `otp`) → reset ok;
`admin_remove_owner` ok / `not_found` / `last_owner`; `smoke.vercel.app` and `vercel.com` →
`invalid_domain`; subdomain and parent of another shop's domain → `domain_taken`; verified domain
with `checked_at` set back to January → cron route POST → 200, `checked_at` bumped, still
verified.

MFA check 2026-12-07 (supabase-js 2.120.0 against local GoTrue, temporary user created with the
service role and deleted afterwards; the seed admin's existing factor was not touched): password
sign-in → `aal1`; enroll → QR `data:image/svg+xml;utf-8,<?xml …`; second enroll with a leftover
unverified factor of the same name → `mfa_factor_name_conflict`; unenroll of the unverified
factor at `aal1` → ok; wrong code → `mfa_verification_failed` (422); right code → claim
`aal2`; new password sign-in → `aal1` with 1 verified TOTP factor; enroll at `aal1` with a
verified factor → `insufficient_aal` (our code answers `already_enrolled` before that);
unenroll verified at `aal2` → ok. The UI flow (`/mfa` page) is the UI agent's part.

## Known gaps / follow-ups

- No audit log of admin actions.
- Admin MFA: no recovery codes and no self-service factor reset (SQL above). No "remember this
  device"; every new session needs a code.
- The `/login` page redirects only `aal2` admins to `/`; an `aal1` admin sees the form again
  (signing in again works; the UI can use `getAdminMfaState()` to send them to `/mfa`).
- One shop per owner (v1). Owners who forgot their password ask the admin for a reset link;
  signed-in owners can change it on `/settings` (Milestone 7, docs/features/shop-dashboard.md).
- A broken domain is noticed within about 24 h by the background re-check (3 per 5-minute tick).
- Vercel endpoints are implemented from the documented API without a live test; test with a real
  token on a staging project before production (`VERCEL_TOKEN`, `VERCEL_PROJECT_ID`).
- An orphaned provider domain remains if the DB update fails after `provider.add` (logged).
- Production: `minimum_password_length` 12+ in Supabase and raise `PASSWORD_MIN_LENGTH` to match.
