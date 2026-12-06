# Roadmap and status

Keep this in sync with the milestone checklist in `/README.md`.

## Milestones (from the brief)

| #   | Milestone                                                                                         | Status              | Notes                                |
| --- | ------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------ |
| 1   | Foundation: schema, RLS, seed, host routing, i18n, env, README                                    | ✅ done (`836a533`) | docs: architecture.md, data-model.md |
| 2   | Availability engine: pure logic, tests, exclusion constraint, transactional booking               | ✅ done (`836a533`) | docs: availability-engine.md         |
| 3   | Customer booking page: 3 paths, "any", OTP, 180-day device, confirmation, cancel link, SMS limits | ✅ done (`8200b64`) | docs: features/customer-booking.md   |
| 4   | Shop dashboard (`app.` host)                                                                      | ✅ done             | docs: features/shop-dashboard.md     |
| 5   | Reminders                                                                                         | ⬜                  | see below                            |
| 6   | Super admin and domains (`admin.` host)                                                           | ⬜                  | see below                            |
| 7   | Pilot polish                                                                                      | ⬜                  | see below                            |

### Milestone 4: shop dashboard

Done. See features/shop-dashboard.md:

- login;
- day and week calendar per staff member;
- manual bookings and booking status actions;
- services, staff, working hours and time off;
- settings with logo upload, plus staff photos.

Security review fixes are in `20261207000002_dashboard_hardening.sql`.

Next: Milestone 5 (reminders). Before it, decide the production SMS provider. Before the pilot,
set the production Auth settings (password length 12+, captcha); see security.md.

- Owner login with Supabase Auth (email + password; signup disabled; accounts created by admin).
- Today/week calendar of bookings per staff member, and status changes (done, no-show,
  cancelled).
- Manual booking and walk-in via `create_booking(..., 'manual', ...)`.
- CRUD for staff, services, staff_services, working hours and time off.
- Shop settings form (validated by `shopSettingsSchema` + `shop_settings_valid`).
- Touching working ranges: forbidden by `working_hours_no_overlap` (D-20). Done.

### Milestone 5: reminders

- pg_cron job (or Vercel Cron) for bookings due within `reminder_before_min`, using
  `bookings_reminder_due_idx`. Send one SMS with the cancel link, then set `reminder_sent_at`
  (idempotent).
- Cleanup jobs: expired `otp_codes`, old `rate_limits`, expired `customer_sessions`.

### Milestone 6: super admin and domains

- `admin.` host. Create shops and owners, set slug, custom domain and status.
- Custom domain provisioning via the Vercel domains API (HTTPS automatic).

### Milestone 7: pilot polish

- Rate limit on availability lookups, backups and PITR decision, HSTS.
- Production SMS provider, monitoring and alerting (the `ALERT:` log lines).
- UX polish (summary bar at 360px).

## Open items / known gaps

| Item                                                                                         | Where                                                                |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Real Georgian SMS provider: **the user's choice** (needs a paid service, so ask first)       | `src/server/sms/`, `PRODUCTION_SMS_PROVIDERS` in `src/server/env.ts` |
| No cleanup of otp_codes / rate_limits / expired sessions                                     | M5                                                                   |
| No rate limit on `getAvailabilityAction`                                                     | M7                                                                   |
| Invalid cancel token returns HTTP 200 (not-found content, because loading.tsx streams first) | `src/app/s/[host]/c/[token]`                                         |
| Sticky summary bar wraps to 2 rows at 360px                                                  | `BookingFlow.tsx`                                                    |
| `database.types.ts` generated but not wired into the Supabase clients                        | `src/server/db/`                                                     |
| Backups / PITR plan                                                                          | before pilot                                                         |
