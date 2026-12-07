# Production deployment checklist

What has to be set up by hand before the pilot runs on real domains. The code never does these
steps itself. Each item links to the doc with the details. Nothing here has been done yet (as of
Milestone 7).

**Progress:** 2026-12-08: Supabase project `Urigod` (ref `cynpojrgvzwandhhtlzn`, linked in
`supabase/.temp`) created; all 12 migrations pushed with `npx supabase db push --remote`;
checked: 14 public tables, all with RLS, cron jobs `urigod-reminders` and `urigod-cleanup`, bucket
`media`, no seed data, no users. `supabase db advisors` reports 3 expected warnings (SECURITY
DEFINER functions callable by `authenticated`: `create_booking` for owner manual bookings,
`has_shop_access` and `is_platform_admin` used by RLS policies). Auth settings set by hand.
Vercel: project `urigod` on the personal Hobby account (the Hobby plan can't deploy the
organization's private repo; since 2026-12-08 the project deploys from the personal
repository `github.com/datodvp/urigod` (git remote `origin`; the organization repo is the remote
`org`): every push to `main` deploys to production; `.vercelignore` keeps `.env*` out of CLI uploads), 6 production variables, live at `https://urigod.vercel.app`
(answers 404 there: that host is no shop). First request failed with 42501 until
`20261211000001_explicit_grants.sql` (D-39); production privileges now equal local ones. Still to
do: domain, admin user, Vault secrets, SMS provider, Pro plan before paying shops.

## 1. Supabase project

- Create the project (region close to Georgia, e.g. Frankfurt). Apply migrations with
  `npx supabase link` + `npx supabase db push`. **Never run `seed.sql` in production** (it creates
  the local test logins).
- **Auth settings** (dashboard → Authentication): see security.md "Production auth settings"
  (signup off, Site URL `https://app.urigod.ge`, redirect URLs, `otp_expiry` 86400, confirm email
  off, minimum password length 12+, **MFA → TOTP enabled**, D-34, **Require current password on
  update = on** (Authentication → Providers → Email; without it any owner or admin access token can
  change the password without knowing the old one, M7 review finding 1). Raise `PASSWORD_MIN_LENGTH` in
  `src/lib/dashboard-contract.ts` to match.
- **Platform admin**: create the user in Authentication → Users (a long unique password), then
  `insert into public.platform_admins (user_id) values ('<uuid>');` in the SQL editor. **Right
  away, from a trusted device**, sign in on `https://admin.urigod.ge` and enroll the authenticator
  app (`/mfa`): until then anyone with the password can enroll their own factor. Then check in the
  SQL editor that exactly one verified factor exists, and repeat this check from time to time (a
  stolen aal2 session could add a second one):

  ```sql
  select id, friendly_name, status, created_at from auth.mfa_factors
  where user_id = '<uuid>';  -- expect exactly 1 row, status 'verified'
  ```

- **Vault secrets** for the reminder job: data-model.md "Vault secrets"
  (`reminder_job_url` = `https://app.urigod.ge/api/cron/reminders`, `reminder_job_secret` = a
  random 32+ char value, the same as `CRON_SECRET`).
- **Backups:** the Pro plan keeps daily backups for 7 days. Point-in-time recovery is a paid
  add-on; decide before the pilot (roadmap.md open items).

## 2. Vercel project

- Environment variables (architecture.md "Environment", template `.env.example`):
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`,
  `ROOT_DOMAIN=urigod.ge`, `OTP_SECRET` (new random value, never the local one), `CRON_SECRET`,
  `SMS_PROVIDER` (see 4), `VERCEL_TOKEN` + `VERCEL_PROJECT_ID` (+ `VERCEL_TEAM_ID`) for custom
  domains, optional `PLATFORM_DOMAINS`.
- Domains: `urigod.ge`, `www.urigod.ge`, `app.urigod.ge`, `admin.urigod.ge` and the wildcard
  `*.urigod.ge` (shop subdomains; needs Vercel nameservers for the wildcard certificate). Shops'
  own domains are added by the admin panel through the Vercel API (features/super-admin.md).
- The first live use of the Vercel domains API is untested (features/super-admin.md "Known gaps"):
  try it with one test domain before giving it to a shop.

## 3. Monitoring (free)

- Add an uptime monitor (any free service, e.g. UptimeRobot) for
  `https://app.urigod.ge/api/health` every 5 minutes. It answers 503 when the reminder job has
  not run for 15 minutes or the database is unreachable (D-36, features/reminders.md).
- The admin overview shows a red banner in the same case.
- Search Vercel logs for `ALERT:` lines from time to time (SMS caps hit, broken config).

## 4. SMS provider (placeholder, D-35)

Only the `console` provider exists, and production refuses it, so OTP codes and reminders are not
sent until a real provider is added. To add one (e.g. a Georgian bulk SMS service):

1. Create `src/server/sms/<name>.ts` implementing `SmsProvider` (`send(to, text)`: `to` is E.164,
   throw on any failure; add a timeout of about 5 s like the reminder sends).
2. Add the name to `SMS_PROVIDERS` and the `switch` in `src/server/sms/index.ts`, and to
   `PRODUCTION_SMS_PROVIDERS` in `src/server/env.ts`. Add its API key as an optional env var
   (it must not fail the env schema; the provider checks it).
3. Set `SMS_PROVIDER=<name>` and the key in Vercel. Reminder texts are Latin GSM-7, ≤ 160 chars
   (one SMS each); OTP texts are Georgian (Unicode, so 70 chars per SMS).
4. Test with one real phone before the pilot; update customer-booking.md and reminders.md.

## 5. After going live

- Book once on a shop page with a real phone, cancel with the SMS link, and check that a reminder
  arrives (bookings more than the reminder lead time ahead).
- Check `https://app.urigod.ge/api/health` answers 200 a few minutes after deployment.
