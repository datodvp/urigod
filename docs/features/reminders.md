# Reminders

**Status:** done (not committed yet) · **Milestone:** 5 · **Last updated:** 2026-12-06

## Specification

Every customer booking gets **exactly one** reminder SMS, sent about `reminder_before_min` minutes
before the appointment. It carries the cancel link. There is no confirmation SMS (brief: minimal
SMS cost).

### Who gets a reminder, and when

The rules are decided in SQL by `public.claim_due_reminders()` (see data-model.md and D-26). A
booking is due when all of these hold:

- `status = 'booked'` and `reminder_sent_at is null`;
- `customer_phone` is a Georgian mobile (`^\+9955[0-9]{8}$`), and the shop is `active`;
- the shop setting `reminder_before_min` > 0 (0 turns reminders off for the shop);
- `now() < start_at ≤ now() + 2880 min`, and `start_at − reminder_before_min ≤ now()`;
- `created_at ≤ start_at − reminder_before_min`. A booking made inside the reminder window gets no
  reminder, because the customer has just seen the confirmation screen.

The job runs every 5 minutes, so a reminder goes out 0–5 minutes after it becomes due. If a run
is missed (app down), the next run catches up as long as the booking hasn't started. The app
also skips any claimed row whose `start_at ≤ now` (`skippedPast`).

### Text format (`src/core/reminders/text.ts#reminderSmsText`)

```
Demo Barbershop: shekhseneba - 8 dek 15:30, tmis shechra. Gaukmeba: https://demo.urigod.ge/c/<48 hex>
```

(`shekhseneba` = შეხსენება, "reminder"; `gaukmeba` = გაუქმება, "cancel".) The format is
`{shop}: shekhseneba - {day} {month} {HH:mm}, {service}. Gaukmeba: {cancelUrl}`.

- **Latin, GSM-7 only, so one SMS (≤ 160 characters).** A single Georgian letter switches an SMS
  to UCS-2 (70 characters per part), which would make each reminder 2–3 billed SMS. This was the
  user's choice (D-27).
- Shop and service names are transliterated with `transliterateGeorgian` (the national system
  **without the ejective apostrophes**: კ and ქ → `k`, პ and ფ → `p`, ტ and თ → `t`, წ and ც →
  `ts`, ჭ and ჩ → `ch`, ყ → `q`, ღ → `gh`, ხ → `kh`, ჟ → `zh`, შ → `sh`, ძ → `dz`; Mtavruli capitals →
  upper-case Latin). Then `toGsm7` keeps only the GSM 03.38 **basic** set: typographic quotes and
  dashes become `"` `'` `-`, `[]{}` become `()`, `€` becomes `EUR`, `₾` becomes `GEL`, accents not
  in the set are stripped (`č` → `c`), whitespace is collapsed, and emoji and other scripts are
  dropped. The extension table (`^{}\[~]|€`) is avoided because each of those costs 2 septets.
- **Owner-controlled names are neutralised** (`smsName`, M5 security review). Shop and service
  names are set by owners but sent in a platform SMS, so after `toGsm7` only letters, digits,
  space and `& ' -` are kept. Everything else (`. / : @ _ ( ) " ! ? # % + =` …) becomes a space,
  and spaces are collapsed. Examples: `Gaukmeba: evil.ge/c/x` → `Gaukmeba evil ge c x`,
  `http://x.y` → `http x y`, `სალონი „ლამაზი”` → `saloni lamazi`. A name therefore can't
  form a link or mimic the cancel URL. The only link in the SMS is the server-built cancel URL.
- Date and time are local in `Asia/Tbilisi` (`localDateOf`, `localMinutesOf` from
  `src/core/availability/time.ts`). Day has no leading zero. Months are `ian feb mar apr mai ivn
ivl agv sek okt noe dek`.
- **Length budget.** The fixed text is 41–42 characters with both names (37–38 with neither). URLs are 73 (`https://demo.urigod.ge/c/…`)
  to 109 characters (40-char slug + `.urigod.ge`). The **cancel URL is never cut.** When the text
  is too long, the steps are, in order:
  1. shorten the service (down to 6 characters);
  2. shorten the shop name (down to 6);
  3. drop the service (and shorten the shop again if needed);
  4. drop the shop (the text then starts with `Shekhseneba`).

  Dangling separators are trimmed. Only a URL longer than about 120 characters can still exceed
  160; it is then sent as a 2-part SMS rather than broken.

### Cancel link

`{siteUrl}/c/{cancel_token}`. `siteUrl` comes from `shopSiteUrl()` in
`src/server/dashboard/site-url.ts`, which the dashboard ("open my site") also uses:

| Case                   | URL                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------ |
| verified custom domain | `https://{custom_domain}` (only when `custom_domain_status = 'verified'`)            |
| production             | `https://{slug}.{ROOT_DOMAIN}` (refused if ROOT_DOMAIN is `localhost` or has no dot) |
| development            | `http://{slug}.{ROOT_DOMAIN}:{APP_PORT}` (default 3000)                              |

A custom domain is used only once verified (Milestone 6): `claim_due_reminders()` returns
`shop_custom_domain` only when `custom_domain_status = 'verified'` (`20261209000001_admin.sql`), and
`runReminderJob` passes it to `shopSiteUrl()` as `domainStatus: "verified"`, which also ignores
unverified domains. Pending or misconfigured domains → slug URL. The cancel page itself is
described in customer-booking.md.

### Caps and what happens when they block

| Rule (in order)                      | Limit    | On block                                                                                                                                                                                                     |
| ------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| platform `sms:reminder:global:1d`    | 5000/day | the run **stops**; this run's claimed but unsent rows are **released** (`reminder_sent_at = null`) and retried next tick; one `ALERT:` per run; counted as `released`                                        |
| shop `sms:reminder:shop:{shopId}:1d` | 500/day  | that reminder is **not sent and stays claimed (lost)**; `ALERT: reminder SMS cap … shop {id}`; counted as `skippedCap`. Deliberate: 500 per shop per day is abnormal, and retrying would re-alert every tick |

The global bucket is checked first, so a shop-cap block has already counted one global hit
(accepted).

### Loss paths (at-most-once)

A claimed reminder is lost (never sent, never retried) when:

- the provider throws, or the send takes longer than 5 s (`failed`; a timed-out SMS may still
  be delivered, but it is never sent twice);
- the rate-limit DB call fails, or the claimed row is malformed (`failed`);
- the shop cap blocks (`skippedCap`);
- the function dies between claim and send (crash, or Vercel killing it at `maxDuration`; the
  run bounds below keep the worst case around 45 s);
- the release after a platform-cap block fails (`ALERT: reminder release failed`).

Released rows (platform cap) are **not** lost; they come back on the next tick while the booking
is still in the future.

After the reminders, the same cron tick re-checks up to 3 stale custom domains
(`refreshStaleDomains`, docs/features/super-admin.md) when the reminder run took < 30 s (no new
check after 10 s, 10 s per domain). It never changes the route's response.

## Context

- Brief Milestone 5: an automatic reminder before the appointment, with the cancel link, and only
  one SMS per booking.
- Scheduling is done by pg_cron + pg_net calling the app (D-25). Rows are claimed before sending,
  which gives at-most-once delivery (D-26). The text is in Latin so each reminder is 1 SMS (D-27).
  Platform-cap blocks release rows and shop-cap blocks burn them (D-28).

## Technical details

- **Files:**
  - `src/core/reminders/text.ts`: pure. `transliterateGeorgian`, `toGsm7`, `smsName`, `isGsm7Basic`,
    `GSM7_BASIC`, `reminderSmsText`, `REMINDER_SMS_MAX` (160).
  - `src/server/reminders.ts`: `runReminderJob(now?, deps?)`. Also exports
    `ReminderSmsUnavailableError`, `ReminderMisconfiguredError`, `REMINDER_BATCH_SIZE` (50),
    `REMINDER_MAX_BATCHES` (10), `REMINDER_SEND_CONCURRENCY` (10), `REMINDER_SEND_TIMEOUT_MS`
    (5 s), `REMINDER_TIME_BUDGET_MS` (20 s), and the types `ReminderJobResult` /
    `ReminderJobDeps` (`claim`, `release`, `sms`, `site`, `elapsedMs`, `log`, optional
    `hit` and `sendTimeoutMs`; injectable for tests).
  - `src/server/reminders-auth.ts`: `isAuthorizedCronRequest(header, secret)` compares SHA-256
    hashes of both sides with `crypto.timingSafeEqual` (constant time, no length leak).
    `cronSecretProblem(secret, nodeEnv)` returns `"unset"`, `"too_short"` (< 32) or
    `"local_value_in_production"` (`LOCAL_CRON_SECRET`), or null when the secret is usable.
  - `src/app/api/cron/reminders/route.ts`: the HTTP entry point.
  - `src/server/heartbeat.ts` (Milestone 7): `recordHeartbeat(job, now)` (upsert into
    `public.job_heartbeats` with `adminDb()`), `getJobHealth(now) → JobHealth`
    (`{ job: "reminders", lastOkAt, stale }`, contract `src/lib/pilot-contract.ts`). Staleness rule:
    `src/core/health/heartbeat.ts#isHeartbeatStale(lastOkAt, now, staleMinutes)` (pure, tested).
  - `src/app/api/health/route.ts`: `GET /api/health` (see "Heartbeat and health check").
  - `src/server/rate-limit-rules.ts#reminderSmsRules(shopId)`.
  - `src/server/dashboard/site-url.ts#shopSiteUrl`: now accepts an explicit `port` (the job has no
    request Host).
  - `src/server/env.ts`: `CRON_SECRET`, `APP_PORT`.
- **Entry point:** `POST /api/cron/reminders` (`runtime = "nodejs"`, `dynamic = "force-dynamic"`,
  `maxDuration = 60`, responses `Cache-Control: no-store`). The proxy matcher skips `/api/`, so
  the route works on any host. `GET` returns 405 with `Allow: POST`.

  | Status | Body                                                         | When                                                                                                                                                                             |
  | ------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 200    | `{claimed, sent, failed, skippedCap, skippedPast, released}` | run finished (also when nothing was due)                                                                                                                                         |
  | 503    | `{error:"not_configured"}`                                   | checked **before auth**: `CRON_SECRET` unset, empty, < 32 chars, or the local value in production (logs `ALERT:` with the reason). Accepted: reveals only that reminders are off |
  | 401    | `{error:"unauthorized"}`                                     | `Authorization` header is missing or isn't exactly `Bearer {CRON_SECRET}`                                                                                                        |
  | 500    | `{error:"misconfigured"}`                                    | production with `ROOT_DOMAIN` `localhost` or without a dot (dead links). Nothing claimed. Logs `ALERT:`                                                                          |
  | 500    | `{error:"sms_unavailable"}`                                  | `getSmsProvider()` throws (production without a real provider). Nothing claimed.                                                                                                 |
  | 500    | `{error:"failed"}`                                           | e.g. DB error. Rows claimed so far stay claimed. Logs `ALERT:`                                                                                                                   |

  One summary line per run:
  `[reminders] claimed=… sent=… failed=… skippedCap=… skippedPast=… released=… ms=…`.

- **Heartbeat and health check (Milestone 7):** after a run that answered **200** (past the
  secret, bearer and config checks; also with 0 SMS), the route calls
  `recordHeartbeat("reminders", now)`, which upserts `public.job_heartbeats` (`job`,
  `last_ok_at`; service role only). The 500 outcomes (`misconfigured`, `sms_unavailable`,
  `failed`) don't record, so a broken job turns stale too. A failed upsert logs
  `ALERT: reminder heartbeat not recorded` and never changes the response. Stale = never ran or
  `last_ok_at` more than `HEARTBEAT_STALE_MINUTES` (15; three missed ticks) before now; a
  timestamp slightly in the future counts as fresh.
  - `GET /api/health` (`src/app/api/health/route.ts`; any host, no auth, `runtime = "nodejs"`,
    `force-dynamic`, `Cache-Control: no-store`): 200 `{"ok":true}` when fresh, 503
    `{"ok":false}` when stale or the DB read fails (logged `[health] heartbeat read failed`).
    Nothing else in the body. Point a free external uptime monitor at
    `https://app.urigod.ge/api/health` (alert on non-200).
  - The admin `(app)` layout shows a red banner when `getJobHealth(now).stale` (rendered by the
    UI; a throw there should not break the admin page).

- **Data flow:**
  1. pg_cron `urigod-reminders` (`*/5 * * * *`) runs `public.trigger_reminder_job()`, which does a
     pg_net `POST {reminder_job_url}` with `Authorization: Bearer {reminder_job_secret}`.
  2. The route checks `cronSecretProblem`, then the bearer. `runReminderJob()` then checks
     `ROOT_DOMAIN` (production) and resolves the SMS provider **before claiming**. Claiming marks
     rows as sent, so without this order a broken deployment would burn every due reminder.
  3. The job loops `adminDb().rpc("claim_due_reminders", { p_limit: 50 })`. It stops when a
     batch has fewer than 50 rows, after 10 batches (at most 500 SMS per tick), when no new claim
     is allowed after 20 s, or when the platform cap blocks. Worst case per batch: 50 / 10 parallel
     sends = 5 rounds × 5 s timeout = 25 s, so a run ends by about 45 s (plus DB calls), inside
     `maxDuration` 60.
  4. Each row is validated with Zod (GUID ids, slug, nullable `shop_custom_domain`, ISO
     `start_at`, Georgian mobile, 48-hex token). A malformed row counts as `failed`.
  5. Per booking: `firstBlockedRule(reminderSmsRules(shop_id))`, with the behaviour from "Caps"
     above. Otherwise it builds the text and calls `getSmsProvider().send(phone, text)` under a
     5 s timeout, 10 at a time.
  6. After the loop, the platform-cap rows are released: `update bookings set reminder_sent_at =
null where id in (…) and shop_id in (…) and reminder_sent_at is not null` (`deps.release`).
     The ids come from this run's claim; the shop filter is defence in depth.
  7. If the provider throws or times out, it counts as `failed` and logs
     `reminder SMS failed: booking {id}, to {maskPhone}` plus the error text, with phones masked
     and 48-hex tokens replaced by `<token>`. **No retry.**
- **DB objects** (owned by `20261208000001_reminders.sql`, see data-model.md):
  `claim_due_reminders(int)` (service_role only, `p_limit` clamped to 1..500),
  `trigger_reminder_job()`, Vault secrets `reminder_job_url` / `reminder_job_secret`, cron jobs
  `urigod-reminders` and `urigod-cleanup`, column `bookings.reminder_sent_at`.
- **Limits and security:**
  - `reminderSmsRules`: platform `sms:reminder:global:1d` 5000/day, then shop
    `sms:reminder:shop:{shopId}:1d` 500/day. These are separate from the OTP buckets.
  - The bearer secret must equal the Vault `reminder_job_secret`.
  - `adminDb()` is used only for the claim RPC and the release update. Both use ids returned by
    the claim, so no shop id is taken from input.
  - Names are sanitised with `smsName` (no links in owner text).
- **Config:**
  - `CRON_SECRET`: any string in the env schema (a typo must not take the site down). The route
    rejects it as `not_configured` (503) when it is unset, shorter than 32 characters, or, in
    production, the local value. Locally it is `local-dev-reminder-secret-0123456789abcdef` (the same as the local Vault value
    from `supabase/seed.sql`).
  - `APP_PORT`: development only. Default 3000, and garbage falls back to 3000 (`.catch`).
  - Production: create the Vault secrets (URL `https://app.urigod.ge/api/cron/reminders` or any
    host of the deployment, plus a random secret) and set `CRON_SECRET` in Vercel to the same
    secret.

## Tests and verification

- `src/core/reminders/text.test.ts`: transliteration (whole alphabet, words, Mtavruli), GSM-7
  sanitizing, Tbilisi date across the UTC midnight, all 12 months, the length budget with the
  longest slug or custom-domain URLs and long Georgian names, the shortening order, a huge URL
  (never cut), names that sanitize to nothing, and `smsName` / link injection (`"Gaukmeba:
evil.ge/c/x"`, `"http://x.y"`, `"www.evil.com"`: no `. / :` from names, exactly one link).
- `src/server/reminders.test.ts` (fakes for claim, rate limit, SMS): text and URL per shop
  (subdomain, custom domain, dev port); no claim when SMS is unavailable; batch cap; time budget;
  platform cap (run stops, unsent rows released with their shop ids, one ALERT; a failed release
  logs ALERT); per-shop cap with ALERT; provider failure (counted, not retried, masked phone, no
  token in logs); a hanging send times out; production with a `localhost` or dotless ROOT_DOMAIN
  refused before claiming; worst-case duration ≤ 50 s; malformed rows; already-started bookings;
  empty queue.
- `src/server/reminders-auth.test.ts`: exact bearer match only (case, extra spaces, prefix and
  suffix rejected; an empty secret never matches), plus `cronSecretProblem` (unset, too short,
  the local value only in production).
- `src/server/env.test.ts`, `rate-limit-rules.test.ts`, `dashboard/site-url.test.ts`: the new env
  vars, the reminder rules and the explicit port.
- **End-to-end, done locally on 2026-12-06:**
  1. Inserted a demo-shop booking (+995555000111, start now + 61 min, `created_at` now − 3 h,
     `reminder_before_min` 120).
  2. `curl -X POST http://localhost:3000/api/cron/reminders -H "Authorization: Bearer local-dev-reminder-secret-0123456789abcdef"`
     returned `200 {"claimed":1,"sent":1,…}`. The dev log showed
     `[SMS to +995555000111] Demo Barbershop: shekhseneba - 6 dek 14:27, tmis shechra. Gaukmeba: http://demo.localhost:3000/c/3f78…`.
     `reminder_sent_at` was set, and the cancel link opened (200).
  3. A second call returned `claimed 0`.
  4. A wrong bearer returned 401, and GET returned 405.
  5. `select public.trigger_reminder_job()` as `postgres` for a second booking gave
     `net._http_response` status 200 with `{"claimed":1,"sent":1,…}`.
  6. The scheduled 09:30 UTC pg_cron tick reached the route by itself (`net._http_response` 200,
     `claimed 0`).
  7. The test rows were deleted.
  8. After the M5 review fixes: a due booking (+995555000333) → POST → `sent 1`, and the SMS was
     printed once. A second POST returned `claimed 0`. Then the release query was run with the
     same filters through PostgREST (`PATCH /rest/v1/bookings?id=in.(…)&shop_id=in.(…)&reminder_sent_at=not.is.null`,
     204). It reset `reminder_sent_at`, and the next POST sent it again (as a release should).
     The test rows were deleted.
- To test locally: run `npm run dev`, insert a due booking like the one above, then run the curl
  command or `select public.trigger_reminder_job();` in Studio. Codes and texts appear in the dev
  console or in `.next/dev/logs/next-development.log`.

## Known gaps / follow-ups

- At-most-once: see "Loss paths". Failed sends are not retried (D-26).
- A booking cancelled between claim and send (a window of seconds) still gets the SMS. Accepted
  (M5 review); its cancel link then shows "already cancelled".
- A job that never reaches the app (pg_cron off, wrong Vault URL or secret, app down) is
  detected by the heartbeat only after 15 minutes, and only if someone looks: the admin banner,
  or an external uptime monitor on `GET /api/health` (must be set up by hand). The cause is
  still only visible in `net._http_response`.
- No delivery reports. `ConsoleSmsProvider` is the only provider. A real provider plus delivery
  monitoring and alerting on `ALERT:` lines is Milestone 7 (roadmap.md).
- Reminder text is Latin only. There is no per-locale text. A customer's language isn't stored.
- Precision is 5 minutes (the cron interval).
- A cancel URL longer than about 120 characters (custom domains over about 60 characters) makes a
  2-part SMS.
