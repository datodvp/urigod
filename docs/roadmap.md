# Roadmap and status

Keep this in sync with the milestone checklist in `/README.md`.

## Milestones (from the brief)

| #   | Milestone                                                                                         | Status                | Notes                                |
| --- | ------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------ |
| 1   | Foundation: schema, RLS, seed, host routing, i18n, env, README                                    | ✅ done (`836a533`)   | docs: architecture.md, data-model.md |
| 2   | Availability engine: pure logic, tests, exclusion constraint, transactional booking               | ✅ done (`836a533`)   | docs: availability-engine.md         |
| 3   | Customer booking page: 3 paths, "any", OTP, 180-day device, confirmation, cancel link, SMS limits | ✅ done (`8200b64`)   | docs: features/customer-booking.md   |
| 4   | Shop dashboard (`app.` host)                                                                      | ✅ done (`c5753cf`)   | docs: features/shop-dashboard.md     |
| 5   | Reminders                                                                                         | ✅ done (`d85b4a1`)   | docs: features/reminders.md          |
| 6   | Super admin and domains (`admin.` host)                                                           | ✅ done (uncommitted) | docs: features/super-admin.md        |
| 7   | Pilot polish                                                                                      | ⬜                    | see below                            |

### Milestone 4: shop dashboard

Done. See features/shop-dashboard.md:

- login;
- day and week calendar per staff member;
- manual bookings and booking status actions;
- services, staff, working hours and time off;
- settings with logo upload, plus staff photos.

Security review fixes are in `20261207000002_dashboard_hardening.sql`.

Milestones 5 and 6 are done; next is Milestone 7. Before the pilot, decide the production SMS provider and
set the production Auth settings (password length 12+, captcha); see security.md.

- Owner login with Supabase Auth (email + password; signup disabled; accounts created by admin).
- Today/week calendar of bookings per staff member, and status changes (done, no-show,
  cancelled).
- Manual booking and walk-in via `create_booking(..., 'manual', ...)`.
- CRUD for staff, services, staff_services, working hours and time off.
- Shop settings form (validated by `shopSettingsSchema` + `shop_settings_valid`).
- Touching working ranges: forbidden by `working_hours_no_overlap` (D-20). Done.

### Milestone 5: reminders

Done. See features/reminders.md, D-25 … D-27:

- pg_cron `urigod-reminders` (every 5 min) → `trigger_reminder_job()` → pg_net POST
  `/api/cron/reminders` (bearer `CRON_SECRET` = Vault `reminder_job_secret`) →
  `runReminderJob` → `claim_due_reminders()` (stamps `reminder_sent_at` first: at-most-once) →
  one Latin GSM-7 SMS (≤ 160 chars) with the cancel link via `SmsProvider`.
- Caps: 5000 reminders/day platform (block → run stops, rows released for the next tick), 500/day
  per shop (block → that reminder is lost), 500 per run. Nothing is claimed without an SMS provider
  or with a broken production `ROOT_DOMAIN`. Owner-supplied names are stripped of link characters
  (`smsName`).
- Cleanup: pg_cron `urigod-cleanup` (03:00 UTC) runs `cleanup_expired()` (OTP codes, rate-limit
  windows, expired device sessions).
- Production setup: Vault secrets `reminder_job_url` / `reminder_job_secret` and `CRON_SECRET`
  in Vercel (same value).

### Milestone 6: super admin and domains

- `admin.` host. Create shops and owners, set slug, custom domain and status.
- Custom domain provisioning via the Vercel domains API (HTTPS automatic).
- Done. Migrations `20261209000001_admin.sql` and `20261209000002_admin_hardening.sql`; server
  layer (admin auth, loaders, shop / owner / domain actions, invite + password links,
  `DomainProvider` with Vercel and a local simulation, verified-domain rule for links, stale-domain
  re-check); admin UI pages; dashboard `/auth/confirm` (button POST) and `/set-password`. See
  docs/features/super-admin.md. Security review done, findings fixed except admin MFA (deferred to
  Milestone 7; security.md "M6 review"). Verified: gates, race test, build, admin login and
  overview in the browser.
- Open: a live test of the Vercel API with a real token (needs the first deployment), production
  Supabase auth settings (security.md).

### Milestone 7: pilot polish

- **Admin MFA** (M6 security review, finding 2): Supabase Auth TOTP for platform admins,
  `getPlatformAdmin` requires `aal2`. Until then the admin account uses a long, unique password.
- Owner "change password" in the dashboard (today only right after an invite / reset link).
- Rate limit on availability lookups, backups and PITR decision, HSTS.
- Production SMS provider, monitoring and alerting (the `ALERT:` log lines).
- Reminder job heartbeat: nothing alerts today when pg_cron never reaches the app (cron off,
  wrong Vault URL or secret, app down). Idea: the route stores its last successful run and an
  uptime check or the admin page flags it when that is older than 15 minutes.
- UX polish (summary bar at 360px).

## Open items / known gaps

| Item                                                                                         | Where                                                                |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Real Georgian SMS provider: **the user's choice** (needs a paid service, so ask first)       | `src/server/sms/`, `PRODUCTION_SMS_PROVIDERS` in `src/server/env.ts` |
| Reminder sends are not retried and there are no delivery reports (at-most-once, D-26)        | with the real SMS provider (M7)                                      |
| No rate limit on `getAvailabilityAction`                                                     | M7                                                                   |
| Invalid cancel token returns HTTP 200 (not-found content, because loading.tsx streams first) | `src/app/s/[host]/c/[token]`                                         |
| Sticky summary bar wraps to 2 rows at 360px                                                  | `BookingFlow.tsx`                                                    |
| `database.types.ts` generated but not wired into the Supabase clients                        | `src/server/db/`                                                     |
| Backups / PITR plan                                                                          | before pilot                                                         |
