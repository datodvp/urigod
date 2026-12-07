# Customer booking site

**Status:** done (commit `4e46bbc`) · **Milestone:** 3 · **Last updated:** 2026-12-06

## Specification

A customer opens a shop's domain (locally `http://demo.localhost:3000`) on their phone and books
an appointment. There is no account and no password. The phone is verified by an SMS code once
per device per shop.

### Start screen

- The shop's name, address (with a Google Maps link) and phone, plus a language switcher (ka/en).
- Three ways to start (`Mode`):
  1. **Service first** (`service`): service, then professional, then date and time.
  2. **Professional first** (`staff`): professional, then service, then date and time.
  3. **Time first** (`time`): date and time, then service, then professional.
- A sticky summary bar shows the choices so far. Tapping a choice goes back to that step. It stays
  one row at 360px: chips shrink and truncate (full text in `title`), the pencil icon is hidden
  below `sm`.

### Rules for the lists

- Each list shows every active item. Items that can't lead to a booking under the current choices
  are disabled. This comes from the availability engine, so the customer can never reach a dead
  end (see `docs/availability-engine.md`).
- The professional step has **"Any professional" (ნებისმიერი)** first. It's available when at
  least one professional can do it.
- The date strip covers today through today + `max_days_ahead` − 1. The time grid uses the
  `slot_step` of 15 or 30 minutes, and the earliest slot is now + `min_notice_min`.

### Confirm (`ConfirmStep`)

- It shows a summary (service, professional, date and time, price ₾, duration).
- **Known device** (valid `urigod_device` cookie for this shop): it shows "Booking as <name>,
  <masked phone>", a name field (prefilled), and the **Book** button. "Not you?" switches to
  phone entry.
- **Unknown device**:
  1. Phone input. Any common Georgian format is accepted (`555 12 34 56`, `+995…`, `995…`) and
     normalized to `+9955XXXXXXXX`.
  2. Then `requestOtpAction` sends a 4-digit code by SMS.
  3. Code + name fields with a resend countdown (60 s), then `verifyOtpAction`.
  4. On success the device cookie is set and the booking is created right away.
- If "Any professional" was chosen, the server picks the professional with the fewest bookings
  that day (ties go to sort order). If a parallel request takes that slot, the server tries the
  next one (up to 3).

### Done screen (`DoneScreen`)

- It shows the booking details with the real professional, "add to calendar"-style info, the
  cancel link, and the rules: cancel until `cancel_cutoff_min` before the start, and a reminder SMS
  `reminder_before_min` before (the reminder is sent in Milestone 5).
- **No confirmation SMS** is sent (SMS cost rule from the brief). The cancel link is shown on
  screen. It will also go in the reminder SMS.

### Cancel page `/c/{token}`

- It's served on the shop's own host. The token is 48 hex characters.
- It shows the booking and its status.
- **Cancel** is allowed while `status = 'booked'` and now < start − `cancel_cutoff_min`. Otherwise
  it explains why (already cancelled, too late, done).
- An unknown token shows a not-found message.

### Errors shown to the customer (`booking.errors.*` in messages)

| Code                                             | Shown when                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `invalid_phone`                                  | not a Georgian mobile                                                                      |
| `rate_limited`                                   | send, verify or booking limit hit (see security.md)                                        |
| `sms_failed`                                     | provider error, or production without a real provider                                      |
| `invalid_code` / `expired` / `too_many_attempts` | OTP check failed / older than 5 min / 5 wrong tries                                        |
| `slot_taken` / `slot_unavailable`                | someone else got it / no longer possible. The flow returns to time selection and refreshes |
| `too_soon` / `too_far`                           | notice or window violated (stale page)                                                     |
| `too_many_bookings`                              | already 3 upcoming online bookings at this shop                                            |
| `not_verified`                                   | device session missing or expired. Back to phone entry                                     |
| `shop_unavailable`, `unknown`, `invalid_input`   | generic error with retry                                                                   |

## Context

- This covers brief Milestone 3: the three booking paths, "Any professional", SMS verification
  only when needed, 180-day device memory, the cancel link and a mobile-first UI.
- SMS costs money, so: there's no OTP for known devices, no confirmation SMS, and send limits are
  checked cheapest-first.
- Decisions are logged in `docs/decisions.md`:
  - 4-digit codes;
  - sessions bound to a shop;
  - the online-only cap of 3;
  - the "any" ranking;
  - the dev console provider.

## Technical details

### Files

| File                                                                                         | Role                                                                                                                                               |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/s/[host]/layout.tsx`                                                                | shop header, locale switcher; `shopForPage` (404 if the host is unknown or mismatched)                                                             |
| `src/app/s/[host]/(book)/page.tsx`                                                           | Server Component: `getBookingOptions(shop)` + `getCurrentCustomer(shop.id)`, then `<BookingFlow>`                                                  |
| `src/app/s/[host]/actions.ts`                                                                | **all Server Actions** (below)                                                                                                                     |
| `src/app/s/[host]/c/[token]/page.tsx`                                                        | cancel page; `getBookingByToken`, dates formatted on the server                                                                                    |
| `src/app/s/[host]/error.tsx`, `(book)/loading.tsx`                                           | error boundary; skeleton for the booking page only (the `(book)` group keeps it off `/c/[token]`, so an invalid cancel token gets a real 404)      |
| `src/lib/booking-contract.ts`                                                                | **the contract**: input/result types of every action, `ANY_STAFF = "any"`                                                                          |
| `src/server/booking-options.ts`                                                              | `getBookingOptions(shop)` gives shop info, active services and staff (with serviceIds), window, cutoff, reminder                                   |
| `src/server/availability.ts`                                                                 | `getAvailability` (see availability-engine.md)                                                                                                     |
| `src/server/bookings.ts`                                                                     | `createOnlineBooking(input, now)`: Zod, engine re-check, `create_booking` RPC, "any" fallback                                                      |
| `src/server/booking-errors.ts`                                                               | `dbBookingError` (P0001 message to code), `toActionBookingError` (internal code to UI code)                                                        |
| `src/server/otp.ts`                                                                          | `requestOtp`, `verifyOtp` (rate limits, hashing, SMS send, `otp_verify` RPC)                                                                       |
| `src/server/otp-code.ts`                                                                     | `generateOtpCode` (crypto `randomInt`, 4 digits), `hashOtpCode` (HMAC), `otpSmsText` (≤ 70 chars = 1 Georgian UCS-2 segment)                       |
| `src/server/customer-session.ts`                                                             | `signInCustomer` (upsert customer by phone, create session, set cookie), `findCustomerByToken`, `getCurrentCustomer(shopId)`, `updateCustomerName` |
| `src/server/tokens.ts`                                                                       | `newSessionToken` (32 bytes base64url), `isSessionToken`, `isCancelToken` (48 hex), `sha256Hex`                                                    |
| `src/server/cancel.ts`                                                                       | `getBookingByToken(shopId, token)`, `cancelBooking(shopId, token)` (calls `cancel_booking_by_token`)                                               |
| `src/core/booking/cancel-policy.ts`                                                          | pure `cancelPolicy(input, now)` → `canCancel`, `deadline` (display only; SQL is the authority)                                                     |
| `src/server/rate-limit.ts`, `rate-limit-rules.ts`                                            | `rateLimitAllows` / `firstBlockedRule` + the rule tables                                                                                           |
| `src/server/client-ip.ts`                                                                    | `clientIpFrom(headers)`, `ipRateLimitKey(ip)` (IPv6 /64, `ip:unknown`)                                                                             |
| `src/server/request.ts`                                                                      | `requestContext()` (shop from Host + IP), `shopForPage(host)`                                                                                      |
| `src/server/sms/*`                                                                           | `SmsProvider` interface, `ConsoleSmsProvider`, `createSmsProvider` / `getSmsProvider`                                                              |
| `src/lib/phone.ts`                                                                           | `normalizeGeorgianMobile` (→ `+9955XXXXXXXX` or null)                                                                                              |
| `src/components/booking/BookingFlow.tsx`                                                     | the state machine: `Mode`, `Step` (`start` → fields in mode order → `confirm` → `done`), `Selection`, summary bar, notices                         |
| `src/components/booking/steps.tsx`                                                           | `ServiceStep`, `StaffStep` (with "any"), `DateTimeStep` (date strip + time grid)                                                                   |
| `src/components/booking/ConfirmStep.tsx`                                                     | stages `known` / `phone` / `code`; calls OTP and booking actions                                                                                   |
| `src/components/booking/DoneScreen.tsx`, `CancelBooking.tsx`, `BookingDetails.tsx`, `ui.tsx` | screens and shared UI                                                                                                                              |
| `src/components/booking/useAvailability.ts`                                                  | calls `getAvailabilityAction` for the current selection; handles loading, error and retry; drops stale responses                                   |
| `src/components/booking/format.ts`                                                           | `useBookingFormat` (dates and prices with a Georgian fallback when the browser lacks `ka` Intl), `formatPhone`, `maskPhone`                        |
| `messages/{ka,en}.json`                                                                      | namespaces `shop`, `booking` (incl. `errors.*`, `fallback*`), `cancel`                                                                             |

### Server Actions (`src/app/s/[host]/actions.ts`)

Each action resolves the shop from the Host header via `requestContext()`, validates input with
Zod, and catches unexpected errors (they're logged and come back as `unknown`).

| Action                                                           | Does                                                                                                                                                                                             |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `getAvailabilityAction(query)`                                   | `availabilityRules` (IP 120/min → 2000/h, Milestone 7), then `getAvailability` for this shop. Throws `invalid_input`, `rate_limited` or `unavailable` (the UI catches throws and offers a retry) |
| `requestOtpAction({ phone })`                                    | `requestOtp`, returns `RequestOtpResult`                                                                                                                                                         |
| `verifyOtpAction({ phone, code, name? })`                        | `verifyOtp`, then `signInCustomer` (cookie), returns `VerifyOtpResult`                                                                                                                           |
| `getCurrentCustomerAction()`                                     | the remembered customer for this shop, or null                                                                                                                                                   |
| `createBookingAction({ serviceId, staffId, date, time, name? })` | needs a device session (`not_verified`); name from input or the customer; `bookingCreateRules` (10/h); `createOnlineBooking`; returns a `BookingSummary` with `cancelPath`                       |
| `cancelBookingAction({ token })`                                 | `cancelBooking(shop.id, token)`                                                                                                                                                                  |

### Booking write path (`createOnlineBooking`)

1. Zod `onlineBookingInput`, then `getActiveShopById`, then `loadAvailabilityData(shop, now)`.
2. `start = localToUtcMs(date, time)`.
3. Candidates: `[staffId]`, or `rankStaffForAny(...)` for `"any"`.
4. For each candidate (max 3):
   - `checkSlot` (engine), then `adminDb().rpc("create_booking", { p_source: "online", … })`.
   - On `slot_taken` with "any", try the next candidate.
   - Other known errors are returned. Unknown errors are thrown.
5. The SQL function is the authority (locks, re-checks, the cap, the exclusion constraint). See
   data-model.md.

### OTP flow

`requestOtp`:

- `normalizeGeorgianMobile`;
- `firstBlockedRule(otpSendRules)`, cheapest first (a global-cap hit logs `ALERT:`);
- insert into `otp_codes` (hash, 5 min TTL);
- `getSmsProvider().send(phone, "<shop>: თქვენი კოდია 1234")`.

On provider failure it logs a masked phone and returns `sms_failed`.

`verifyOtp`:

- checks `otpVerifyRules`;
- calls the `otp_verify` RPC;
- maps `ok` → success, `invalid` and `not_found` → `invalid_code`, `expired` → `expired`,
  `too_many_attempts` → `too_many_attempts`. An unexpected value throws.

### Device session

- After a verified OTP, `signInCustomer`:
  1. upserts `customers` by phone and updates the name if one was given;
  2. inserts `customer_sessions` with the sha256 of a new token, this `shop_id`, and a 180-day
     expiry;
  3. sets the cookie `urigod_device` (httpOnly, sameSite=lax, secure in prod, path /, maxAge 180
     days).
- The cookie is per host, and the session row is per shop, so a replay on another shop resolves
  to nothing.
- `last_used_at` is touched at most once a day.

## Tests and verification

- **Unit tests:**
  - `otp.test.ts`, `otp-code.test.ts`, `customer-session.test.ts`, `tokens.test.ts`;
  - `client-ip.test.ts`, `rate-limit.test.ts`, `rate-limit-rules.test.ts`;
  - `booking-errors.test.ts`, `cancel-policy.test.ts`, `sms/index.test.ts`, `env.test.ts`;
  - plus the engine tests.
- `npm run test:race`: 8 parallel bookings, exactly 1 succeeds.
- **Manual E2E in the browser at 360×740:**
  1. haircut, 15:00, any professional;
  2. OTP read from the dev console;
  3. booked (assigned to ლუკა);
  4. cancelled via `/c/{token}`.
     Also verified: anon is denied on tables and RPCs.

## Known gaps / follow-ups

- No real Georgian SMS provider yet (the user will choose). Production refuses to send codes until
  one is added to `SMS_PROVIDERS` / `PRODUCTION_SMS_PROVIDERS`.
- In dev, React StrictMode doubles availability requests (dev only).
- `getAvailabilityAction` is limited per IP only (`availabilityRules`: `availability:1m:{ipKey}` 120 / min, then `availability:1h:{ipKey}` 2000 / h; no shop or global bucket, so one client can't block a shop's customers). Customers behind one carrier CGNAT address share the bucket; the limits are generous for that. Each call costs one `rate_limit_hit` RPC per rule (two DB writes) on top of the availability queries. In production the thrown message is redacted by Next, so the UI shows its generic retry for `rate_limited` too.
- A working-range merge mismatch between the engine and SQL (see availability-engine.md).
