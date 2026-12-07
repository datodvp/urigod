# Shop owner dashboard

**Status:** in progress (server layer and UI done, not committed) · **Milestone:** 4 · **Last updated:**
2026-12-07

## Specification

The dashboard is where a shop owner runs their shop: sign in, see the day or week calendar of
bookings per staff member, change booking statuses, add bookings by hand (walk-ins, phone calls),
and manage services, staff (with photos, services, working hours, time off) and shop settings
(profile, logo, booking rules), and change their own password (Milestone 7).

- **Who:** users with a `shop_members` row, role `owner`. There's no signup; owners are created by
  the super admin (Milestone 6, docs/features/super-admin.md), who sends them a one-time link
  (`/auth/confirm` → `/set-password`, D-29); locally also by the seed (`owner@demo.test` /
  `demo-owner-pass`).
- **Where:** host `app.{ROOT_DOMAIN}` (locally `http://app.localhost:3000`), internal route tree
  `/dashboard/…` (the proxy rewrites; see architecture.md). Login page: `/login`.
- **One shop per owner in v1.** If a user owns several shops, the oldest membership is used; there
  is no shop switcher.
- **Time:** local dates `"YYYY-MM-DD"` and times `"HH:mm"` in `Asia/Tbilisi`; instants as ISO UTC.
  Weeks start on **Monday** (D-21); weekday numbers in data stay 0 = Sunday … 6 = Saturday.

### Rules

| Area           | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in        | Email + password (D-18). Rate limit: IP 10 / 15 min, then email 10 / hour, every attempt counts. Wrong email or password → `invalid_credentials`. A valid account that owns no shop is signed out again → `no_shop`.                                                                                                                                                                                                                                              |
| Calendar       | URL `/?view=day\|week&date=YYYY-MM-DD&staff=<id>`; invalid or missing params fall back to day / today / all staff (an unknown staff id = all staff). Shows the filtered staff member, or all active staff + inactive staff that have bookings in the range, by `sort_order` then name.                                                                                                                                                                            |
| Calendar data  | Working hours expanded per shown date; time off and bookings that **overlap** the range `[local midnight of first date, local midnight after last date)`. Cancelled bookings are included (the UI may fade them).                                                                                                                                                                                                                                                 |
| Booking status | `booked → done \| no_show \| cancelled`; `done \| no_show → booked` (undo); `cancelled` is final (`invalid_transition`). Same status again = no-op success. Cancelling sets `cancelled_at`. Undo can hit `slot_taken` if the time was booked meanwhile.                                                                                                                                                                                                           |
| Manual booking | Any minute; working hours, notice, grid and buffer are **not** enforced (owner's call); overlaps always are (`slot_taken`). Staff and service must be active (`staff_unavailable` / `service_unavailable`). Name optional (≤ 100), phone optional (Georgian mobile → E.164, else `invalid_phone`). No customer record, no SMS.                                                                                                                                    |
| Services       | Name 1–100, price 0–99999.99 ₾ with ≤ 2 decimals, duration 5–600 min in steps of 5. No delete: deactivate. Past bookings keep their snapshots.                                                                                                                                                                                                                                                                                                                    |
| Staff          | Name 1–100. No delete: deactivate. Services replaced as a set (≤ 200 ids, all from the same shop).                                                                                                                                                                                                                                                                                                                                                                |
| Working hours  | Replaced as a whole week (≤ 50 ranges). `end > start`, max `23:59`. Ranges on one weekday may **not overlap or touch** (10–14 + 14–20 must be 10–20; D-20) → `overlapping_ranges`. Empty week = never works.                                                                                                                                                                                                                                                      |
| Time off       | Local start/end, end after start, span ≤ 366 days; reason optional (≤ 200). A whole day = 00:00 → next day 00:00. The staff page lists time off that hasn't ended, soonest first.                                                                                                                                                                                                                                                                                 |
| Shop profile   | Name 1–100, address ≤ 200, phone optional: Georgian mobile **or landline** (`normalizeGeorgianPhone`) → E.164, else `invalid_phone`. `slug`, `custom_domain`, `status` are super-admin only.                                                                                                                                                                                                                                                                      |
| Shop settings  | The whole `ShopSettings` object, validated by `shopSettingsSchema` and `shop_settings_valid()`.                                                                                                                                                                                                                                                                                                                                                                   |
| Password       | Settings → "Change password": current + new + repeat. New password `PASSWORD_MIN_LENGTH` (8) chars … `PASSWORD_MAX_BYTES` (72) UTF-8 bytes, must match the repeat (client only). Server (`changePasswordAction`, src/lib/pilot-contract.ts): sends the current password to GoTrue, which checks it (`require_current_password`, M7 review; `wrong_password`), 5 attempts / hour (`rate_limited`), `weak_password`, `same_password`. Other devices stay signed in. |
| Images         | Logo and staff photo: resized in the browser to ≤ 256×256 WebP (D-19), server accepts `image/webp`, ≤ 300 KB, valid RIFF/WEBP header, ≤ 256 px per side (`invalid_image` / `too_large`).                                                                                                                                                                                                                                                                          |

## Context

Milestone 4 of the brief: "shop dashboard". It is the owner's side of the booking site
(`customer-booking.md`): the calendar shows what customers booked online, and the owner can add
walk-ins without SMS cost. Relevant decisions: D-18 (password login), D-19 (browser-side image
resizing), D-20 (no touching working ranges), D-21 (Monday weeks), D-22 (session refresh in the
proxy), D-23 (manual bookings skip the engine pre-check).

## Technical details

### Files

| File                                                                   | Role                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/lib/dashboard-contract.ts`                                        | **The contract**: every type, error code and constant shared by UI and server (`UPLOAD_MAX_BYTES`, `IMAGE_MAX_PX`).                                    |
| `src/proxy.ts`                                                         | Host routing + Supabase session refresh on app/admin hosts only.                                                                                       |
| `src/core/booking/status.ts`                                           | Pure: `canTransition(from, to)`, `allowedTransitions(from)`, `isBookingStatus`, `BOOKING_STATUSES`.                                                    |
| `src/core/schedule/schedule.ts`                                        | Pure: `mondayOf`, `calendarDates(view, date)`, `dateRangeInstants(dates, tz)`, `expandWorkingHours`, `hasOverlappingRanges`.                           |
| `src/server/dashboard/owner.ts`                                        | `getOwner()` (cached per request) / `requireOwner()` (redirects to `/login`).                                                                          |
| `src/server/dashboard/site-url.ts`                                     | `shopSiteUrl()` for `OwnerShop.siteUrl`.                                                                                                               |
| `src/server/dashboard/schemas.ts`                                      | All Zod input schemas + `parseCalendarQuery`, `timeOffInstants`.                                                                                       |
| `src/server/dashboard/action.ts`                                       | `ownerAction(name, schema, raw, run)` and `fail(code)`: the shared action runner.                                                                      |
| `src/server/dashboard/db-errors.ts`                                    | `businessError` (P0001 message → code), `isExclusionViolation` (23P01), `isForeignKeyViolation` (23503), `isCheckViolation` (23514), `logActionError`. |
| `src/server/dashboard/calendar.ts`                                     | Page loaders `getCalendar(searchParams, now?)`, `getManualBookingOptions()`.                                                                           |
| `src/server/dashboard/catalog.ts`                                      | Page loaders `listServices()`, `listStaff()`, `getStaffDetail(id, now?)`, `getShopSettingsPage()`.                                                     |
| `src/server/dashboard/pg-time.ts`                                      | Postgres `time` → minutes / `"HH:mm"`.                                                                                                                 |
| `src/server/dashboard/auth.ts`                                         | `signIn(raw)`, `signOut()`.                                                                                                                            |
| `src/server/dashboard/bookings.ts`                                     | `setBookingStatus(raw, now?)`, `createManualBooking(raw)`.                                                                                             |
| `src/server/dashboard/catalog-mutations.ts`                            | `saveService`, `saveStaff`, `setStaffServices`, `setWorkingHours`, `addTimeOff`, `deleteTimeOff`.                                                      |
| `src/server/dashboard/settings.ts`                                     | `saveShopProfile`, `saveShopSettings`.                                                                                                                 |
| `src/server/dashboard/uploads.ts`                                      | `uploadLogo`, `removeLogo`, `uploadStaffPhoto`, `removeStaffPhoto`.                                                                                    |
| `src/server/dashboard/image.ts`                                        | Pure: `readWebpSize`, `validateWebpUpload`, `mediaObjectPath`, `MEDIA_BUCKET`.                                                                         |
| `src/server/rate-limit-rules.ts`                                       | `ownerSignInRules({ ipKey, email })`.                                                                                                                  |
| `src/lib/phone.ts`                                                     | `normalizeGeorgianPhone` (mobile or landline, for the shop phone).                                                                                     |
| `src/app/dashboard/actions/{auth,bookings,services,staff,settings}.ts` | `"use server"` wrappers, one per contract action.                                                                                                      |

### Entry points

Page loaders (Server Components only; each calls `requireOwner()` itself):

| Loader                            | Returns                                                    |
| --------------------------------- | ---------------------------------------------------------- |
| `requireOwner()` / `getOwner()`   | `{ userId, email, shop: OwnerShop }` (getOwner: or `null`) |
| `getCalendar(await searchParams)` | `CalendarData`                                             |
| `getManualBookingOptions()`       | `ManualBookingOptions`                                     |
| `listServices()`                  | `ServiceItem[]`                                            |
| `listStaff()`                     | `StaffListItem[]`                                          |
| `getStaffDetail(id)`              | `StaffDetail \| null` (→ `notFound()`)                     |
| `getShopSettingsPage()`           | `SettingsPageData`                                         |

`getCalendar` takes the **raw** `searchParams` object (`Record<string, string | string[] |
undefined>`), not a parsed `CalendarQuery`; it parses them itself and returns the effective query
in `CalendarData.query`.

Server Actions (`src/app/dashboard/actions/`), signatures exactly as in the contract:

| Action                                            | Success data       | Extra errors                                                              |
| ------------------------------------------------- | ------------------ | ------------------------------------------------------------------------- |
| `signInAction({ email, password })`               | –                  | `invalid_credentials`, `rate_limited`, `no_shop`                          |
| `signOutAction()`                                 | redirects `/login` | –                                                                         |
| `setBookingStatusAction({ bookingId, status })`   | –                  | `invalid_transition`, `slot_taken`                                        |
| `createManualBookingAction(input)`                | `{ id }`           | `invalid_phone`, `slot_taken`, `staff_unavailable`, `service_unavailable` |
| `saveServiceAction(input)`                        | `{ id }`           | –                                                                         |
| `saveStaffAction(input)`                          | `{ id }`           | –                                                                         |
| `setStaffServicesAction({ staffId, serviceIds })` | –                  | –                                                                         |
| `setWorkingHoursAction({ staffId, ranges })`      | –                  | `overlapping_ranges`                                                      |
| `addTimeOffAction(input)`                         | `{ id }`           | –                                                                         |
| `deleteTimeOffAction({ id })`                     | –                  | –                                                                         |
| `uploadStaffPhotoAction(FormData{staffId,file})`  | `{ url }`          | `invalid_image`, `too_large`                                              |
| `removeStaffPhotoAction({ staffId })`             | –                  | –                                                                         |
| `saveShopProfileAction(input)`                    | –                  | `invalid_phone`                                                           |
| `saveShopSettingsAction(settings)`                | –                  | –                                                                         |
| `uploadLogoAction(FormData{file})`                | `{ url }`          | `invalid_image`, `too_large`                                              |
| `removeLogoAction()`                              | –                  | –                                                                         |

Every action may also return the common errors `unauthorized` (no valid owner session → UI sends
the user to `/login`), `invalid_input` (Zod or a CHECK constraint), `not_found` (id not in the
owner's shop) and `unknown` (logged). `signInAction` returns `invalid_input` for a malformed email.

SQL used: `create_booking(..., p_source => 'manual')`, `set_working_hours(p_staff_id, p_ranges
jsonb)`, `set_staff_services(p_staff_id, p_service_ids uuid[])`, `rate_limit_hit` (service role),
the `bookings_status_guard` trigger, Storage bucket `media`. See data-model.md.

### Data flow

- **Session:** browser → `src/proxy.ts` (app host: refresh tokens if expired, set cookies on
  request + rewrite response) → page/action → `getOwner()`: `auth.getClaims()` (verified JWT) →
  `shop_members` (role owner, oldest) → `shops` row → `OwnerShop` with `siteUrl`.
- **`siteUrl`:** `https://{custom_domain}` if set; else `https://{slug}.{ROOT_DOMAIN}` in
  production; in development `http://{slug}.{ROOT_DOMAIN}` plus the port of the dashboard's own
  Host header (`app.localhost:3000` → `:3000`). No extra env var.
- **Loaders:** `userDb()` (RLS) + `.eq("shop_id", shop.id)` on every query. The calendar loads
  staff, services (names) and overlapping bookings in parallel, then working hours and overlapping
  time off for the shown staff only, and expands hours with `expandWorkingHours`.
- **Mutations:** `ownerAction` → owner check → Zod → run (child ids re-checked against the shop,
  then write with `userDb()` scoped by shop id) → map DB errors → `revalidatePath("/dashboard",
"layout")` on success.
- **Status change:** read status (shop-scoped) → same status: ok → `canTransition` → update
  `{ status, cancelled_at }` with `.eq("status", previous)` (optimistic; a concurrent change →
  `invalid_transition`) → P0001 `invalid_transition` / 23P01 → `slot_taken`. The trigger owns
  `cancelled_at` too.
- **Manual booking:** normalize phone → `localToUtcMs(date, time, Asia/Tbilisi)` →
  `rpc("create_booking", { p_source: "manual", p_customer_id: null, p_customer_name, p_customer_phone })`
  with the owner's session (the function checks ownership: `forbidden` → `unauthorized`).
- **Uploads:** see security.md "Storage (images)" for the full pipeline (owner → staff in shop →
  `validateWebpUpload` → `adminDb().storage` upload at a server-built path → save URL with the
  owner session → delete the previous object only if it is ours).

### Error mapping

| DB / auth error                                                                   | Returned                                                                                |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| P0001 `invalid_transition` (trigger)                                              | `invalid_transition`                                                                    |
| 23P01 exclusion violation (`bookings_no_overlap`)                                 | `slot_taken`                                                                            |
| P0001 `slot_taken` / `staff_unavailable` / `service_unavailable` (create_booking) | same code                                                                               |
| P0001 `forbidden` (create_booking)                                                | `unauthorized`                                                                          |
| P0001 `shop_unavailable` (shop deactivated)                                       | `unknown` (logged)                                                                      |
| P0001 `not_found` / `invalid_input` / `overlapping_ranges` (RPCs)                 | same code                                                                               |
| 23503 FK violation                                                                | `invalid_input` (service ids) / `not_found` (time off staff)                            |
| 23514 CHECK violation                                                             | `invalid_input`                                                                         |
| GoTrue `invalid_credentials` / HTTP 400                                           | `invalid_credentials`                                                                   |
| GoTrue HTTP 429                                                                   | `rate_limited`                                                                          |
| anything else                                                                     | `unknown`, logged as `[dashboard <action>] failed { message, code }` with phones masked |

### Limits and security

See security.md: "Owner accounts", "Owner session flow", "Storage (images)", rate limit table.

## UI

Mobile first (checked at 360×740), also laid out for tablet/laptop. Visual language, Tailwind
conventions and the button/input classes come from the customer booking UI
(`src/components/booking/ui.tsx`, re-exported by `src/components/dashboard/ui.tsx`). Every tap
target is ≥ 44 px (`min-h-11`/`size-11`; primary buttons `min-h-12`). No UI dependency was added.

### Routes (internal tree `src/app/dashboard/`, browser paths on `app.{root}`)

| Browser path     | File                                              | Loader / action                                                                                                                           |
| ---------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `/login`         | `login/page.tsx`                                  | `getOwner()` → signed in: `redirect("/")`; form → `signInAction`; `?error=link_invalid` → info alert `dashboard.login.linkInvalid`        |
| `/auth/confirm`  | `auth/confirm/page.tsx`                           | GET: `readConfirmLink(searchParams)` (no token use; malformed → `/login?error=link_invalid`) → `ConfirmLinkForm` POST `confirmLinkAction` |
| `/set-password`  | `set-password/page.tsx`                           | `getOwner()` (none → `/login?error=link_invalid`) → `SetPasswordForm` → `setPasswordAction` → `router.replace("/")`                       |
| (shell)          | `(app)/layout.tsx`                                | `requireOwner()`; `generateMetadata` title template `%s · {shop}`                                                                         |
| `/`              | `(app)/page.tsx`                                  | `getCalendar(await searchParams)` → `CalendarView`                                                                                        |
| `/bookings/new`  | `(app)/bookings/new/page.tsx`                     | `getManualBookingOptions()`; prefill `?date=&time=&staff=`                                                                                |
| `/services`      | `(app)/services/page.tsx`                         | `listServices()`                                                                                                                          |
| `/services/new`  | `(app)/services/new/page.tsx`                     | `requireOwner()`                                                                                                                          |
| `/services/[id]` | `(app)/services/[id]/page.tsx`                    | `listServices()` + find by id, else `notFound()`                                                                                          |
| `/staff`         | `(app)/staff/page.tsx`                            | `listStaff()`                                                                                                                             |
| `/staff/new`     | `(app)/staff/new/page.tsx`                        | `requireOwner()`; profile only, then `router.replace("/staff/{id}")`                                                                      |
| `/staff/[id]`    | `(app)/staff/[id]/page.tsx`                       | `getStaffDetail(id)` → `notFound()`; passes server `today`                                                                                |
| `/settings`      | `(app)/settings/page.tsx`                         | `requireOwner()` (email, siteUrl) + `getShopSettingsPage()`; the password card needs no loader                                            |
| loading / errors | `(app)/loading.tsx`, `error.tsx`, `not-found.tsx` | skeleton; `dashboard.common.pageError` + retry; not found + link                                                                          |

`(app)` is a route group so `/login`, `/auth/confirm` and `/set-password` have no shell and no `requireOwner()` (they use `AuthScreen`). The old placeholder `src/app/dashboard/page.tsx`
was removed. Links use browser paths (`/services`), never `/dashboard/...`; the proxy rewrites.

Link pages copy: `dashboard.login.linkInvalid`, `dashboard.confirmLink.*` (metaTitle, inviteTitle/Text, recoveryTitle/Text, continue, continuing), `dashboard.setPassword.*` (title, subtitle with {shop}, password, repeat, show/hide, hint/tooShort with {min}, tooLong, mismatch, weak, linkRequired, submit, submitting). Verified in the browser with the admin flow (super-admin.md, UI → Verified).

### Components (`src/components/dashboard/`)

| File                                | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useAction.ts`                      | `useAction()`: runs a Server Action in a transition → `pending`, `error` (code), `success`, `reset`; `"unauthorized"` → `router.replace("/login")`; a thrown action → `"network"`; optional `onOk` / `onError`. `useErrorText()` → `dashboard.errors.<code>` (fallback `unknown`).                                                                                                                                                                                              |
| `ui.tsx`                            | `PageHeader` (back link), `Section`, `Field` (label/hint/error), `Switch` (checkbox `role="switch"`), `FormFooter` (save button + error + "saved", `errorOverride` for contextual texts), `InactiveBadge`, `PlusIcon`, button/select classes.                                                                                                                                                                                                                                   |
| `format.ts`                         | `useDashboardFormat()` = `useBookingFormat()` (prices, dates with the Georgian Intl fallback, Tbilisi times) + `weekdayName`, `span` (min → "2 სთ", "1 დღე"), `timeRange`; `WEEK_ORDER` (Monday first); `addMinutesToTime`.                                                                                                                                                                                                                                                     |
| `TimeSelect.tsx`                    | 24 h time as one native `<select>` (`step` 5/15 min, optional `23:59`); an off-grid current value is kept as an extra option. Native `<input type=time>` shows AM/PM on some phones, hence no time input.                                                                                                                                                                                                                                                                       |
| `image-resize.ts`                   | `resizeToWebp(file)`: see "Image upload" below.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ImageUpload.tsx`                   | Logo / staff photo picker: preview, upload right away, remove, errors, "saved"/"removed".                                                                                                                                                                                                                                                                                                                                                                                       |
| `NavLinks.tsx`                      | Nav items (`usePathname` for `aria-current`): bottom tab bar (`variant="bottom"`) or sidebar list (`"side"`). `/bookings/*` counts as Calendar.                                                                                                                                                                                                                                                                                                                                 |
| `LoginForm.tsx`                     | Email + password (show/hide); the Server Action comes in as prop `signIn` (`signInAction` here, `adminSignInAction` on the admin), errors from `errorNamespace` (`dashboard.errors` default); on ok `router.replace(redirectTo)` (prop, default `"/"`; the admin passes `"/mfa"`) + `refresh()`.                                                                                                                                                                                |
| `AuthScreen.tsx`                    | Signed-out page frame (brand + language, centred title/subtitle/content); used by `/login`, `/auth/confirm`, `/set-password` and the admin `/login` and `/mfa`.                                                                                                                                                                                                                                                                                                                 |
| `ConfirmLinkForm.tsx`               | "Continue" button of `/auth/confirm`: plain `<form action={confirmLinkAction}>` with hidden `token_hash` + `type` (works without JS); `useFormStatus` spinner. Only this POST uses the token (D-32).                                                                                                                                                                                                                                                                            |
| `SetPasswordForm.tsx`               | New password + repeat (show/hide); client checks `PASSWORD_MIN_LENGTH`, `PASSWORD_MAX_BYTES` (UTF-8), match; errors `weak_password` → `setPassword.weak`, `link_required` → `setPassword.linkRequired`, `unauthorized` → `/login?error=link_invalid`, others `dashboard.errors`.                                                                                                                                                                                                |
| `calendar/CalendarView.tsx`         | Toolbar (prev/next, date label opens a native date picker via `showPicker()`, Today, Day/Week), staff chips, "show cancelled (n)" toggle (default hidden), FAB "+" on phones / button on md+, `BookingSheet`.                                                                                                                                                                                                                                                                   |
| `calendar/DayTimeline.tsx`          | Day grid: sticky time gutter + sticky staff header, one column per staff (`minmax(9.5rem,1fr)`, horizontal scroll on phones), 1.4 px/min. Grey = outside `hours`, hatched = time off, red line = now (`useSyncExternalStore` minute clock, client only). Tap empty space → `/bookings/new?date&time&staff` (rounded down to 15 min).                                                                                                                                            |
| `calendar/WeekList.tsx`             | Week: Monday–Sunday cards (1 col phones, 2 md, 4 xl, 7 2xl); day heading → day view; staff filter adds that person's hours / "day off" / time off.                                                                                                                                                                                                                                                                                                                              |
| `calendar/BookingSheet.tsx`         | Native `<dialog>` (`showModal`, Esc, backdrop tap): bottom sheet on phones, centred from `sm`. Details (tel: link, price, duration, source, status badge); actions from `allowedTransitions(status)`; cancel needs an inline confirm; `slot_taken` on undo has its own text.                                                                                                                                                                                                    |
| `calendar/calendar-utils.ts`        | `calendarHref`, `shiftDate`, `minutesOnDate` (clips intervals to a local day), `bookingsStartingOn`, `visibleHours` (hours covering working ranges + bookings, default 09–21), status colours.                                                                                                                                                                                                                                                                                  |
| `ManualBookingForm.tsx`             | Staff chips → services of that staff (cleared when not offered) → date + `TimeSelect` step 5 → "ends at" → optional name/phone. Success → `router.push("/?view=day&date=…")`.                                                                                                                                                                                                                                                                                                   |
| `ServiceForm.tsx`, `ListPieces.tsx` | Service form (client checks mirror `saveServiceInput`); `ServiceList` / `StaffList` with empty states, inactive greyed, "no delete — deactivate" hint.                                                                                                                                                                                                                                                                                                                          |
| `PageTitle.tsx`                     | `PageHeader` wrapper for Server Component pages.                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `staff/StaffEditor.tsx`             | Profile, photo, services checkboxes (`setStaffServicesAction`), hours, time off; 2 columns from `lg`.                                                                                                                                                                                                                                                                                                                                                                           |
| `staff/StaffProfileForm.tsx`        | Name / order / active (`saveStaffAction`); create → `/staff/{id}`.                                                                                                                                                                                                                                                                                                                                                                                                              |
| `staff/WorkingHoursEditor.tsx`      | Week Monday first, 0..n ranges per day (none = day off), add/remove range, "copy to all days". Client check per day: end > start, and `hasOverlappingRanges` (same pure function as the server, D-20) → inline `hours.overlapError` + summary naming the days; server `overlapping_ranges` shows the same text.                                                                                                                                                                 |
| `staff/TimeOffSection.tsx`          | Upcoming list (whole days shown as dates, else date+time → date+time) with inline delete confirm; add form with "whole days" switch (first/last day → `00:00` → day after last `00:00`), client checks end > start and ≤ 366 days.                                                                                                                                                                                                                                              |
| `settings/SettingsEditor.tsx`       | Profile (`saveShopProfileAction`, phone shown via `formatPhone`), logo, booking rules (`saveShopSettingsAction`: slot step 15/30 radio, selects for notice / buffer / cancel cutoff / reminder with human units, max days 1–90, booking-site language), account (email, site link, language, sign out), then the "Change password" card (`ChangePasswordForm`).                                                                                                                 |
| `settings/ChangePasswordForm.tsx`   | Current / new / repeat password (one show/hide toggle for all three; `autocomplete` current-password / new-password). Client checks: current not empty (`changePassword.currentMissing`), `PASSWORD_MIN_LENGTH` (`tooShort`), `PASSWORD_MAX_BYTES` UTF-8 (`tooLong`), match (`mismatch`), shown after the first submit. `useAction` + `FormFooter` → `changePasswordAction`; success clears the fields and shows `changePassword.saved`; editing a field hides the last result. |

`src/components/LocaleSwitcher.tsx` got an optional `size="lg"` (44 px buttons) used by the
dashboard; the shop header keeps the small default.

### Shell

Phones: sticky header (logo or initial, shop name, "open booking site" icon → `OwnerShop.siteUrl`
in a new tab, language, sign-out icon), content with `pb-24`, fixed bottom tab bar (Calendar,
Services, Staff, Settings; safe-area padding). From `md`: left sidebar (shop, nav, site link, sign
out, language). `status === "inactive"` → amber banner `dashboard.shell.inactiveBanner`. Sign out is
a `<form action={signOutAction}>` (works without JS).

### State handling

- Server data only via the page loaders; mutations via Server Actions, which `revalidatePath` the
  dashboard, so the page re-renders in the same round trip (no client refetch). Client state is
  limited to form fields, the open booking id, and the "show cancelled" toggle.
- Calendar navigation is URL-based (`?view&date&staff`, built by `calendarHref`).
- Forms keep their values on error; inputs are prefilled from the loader and remounted per id
  (`key`). Pending: button disabled + spinner + "saving…". Success: green `role="status"` line.
- Client checks mirror the Zod schemas so most mistakes never reach the server; server errors
  still map to friendly texts.

### Image upload (`image-resize.ts` → `ImageUpload.tsx`)

`resizeToWebp(file)`: rejects non-images and files > 30 MB, `createImageBitmap` (EXIF orientation
applied by the browser), scale to fit `IMAGE_MAX_PX` (256) keeping the aspect ratio (never
upscale), draw on a canvas with high-quality smoothing, `toBlob("image/webp", 0.85)`, falling back to
0.7 / 0.5 if over `UPLOAD_MAX_BYTES`. A browser that returns a non-WebP blob (no WebP encoder) →
`invalid_image`; still too big → `too_large`. The blob is sent as FormData `file` (+ `staffId`
for staff photos). Logos are shown round (`object-cover`).

### Message keys (`messages/ka.json` + `en.json`, namespace `dashboard`)

`nav.*`, `shell.*`, `login.*`, `common.*`, `errors.*` (every action error code + `network`),
`format.*` (weekday names, min/h/day units), `calendar.*`, `status.*`, `bookingSheet.*`,
`manual.*` (incl. `manual.errors.{slot_taken,rate_limited,too_far,invalid_phone}` — contextual
texts that override `errors.*` on the manual booking form), `services.*`, `staff.*`, `hours.*`,
`timeOff.*`, `image.*`, `settings.*` (`settings.phoneError` overrides `invalid_phone` for the shop
phone, which may be a landline), `changePassword.*` (title, hint, current, next, nextHint/tooShort
with {min}, repeat, show, hide, currentMissing, tooLong, mismatch, submit, saved).

| Error code                                         | Shown where / key                                                                 |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| `invalid_credentials`, `rate_limited`, `no_shop`   | login, `errors.*`                                                                 |
| `invalid_transition`                               | booking sheet, `errors.invalid_transition`                                        |
| `slot_taken`                                       | sheet (undo) `bookingSheet.undoSlotTaken`; manual form `manual.errors.slot_taken` |
| `invalid_phone`                                    | manual `manual.errors.invalid_phone`; settings `settings.phoneError`              |
| `staff_unavailable`, `service_unavailable`         | manual form, `errors.*`                                                           |
| `too_far`, `rate_limited` (manual)                 | `manual.errors.too_far`, `manual.errors.rate_limited`                             |
| `overlapping_ranges`                               | hours editor, `hours.overlapError`                                                |
| `invalid_image`, `too_large`                       | image upload, `errors.*`                                                          |
| `wrong_password`, `weak_password`, `same_password` | change-password card, `errors.*`                                                  |
| `invalid_input`, `not_found`, `unknown`, `network` | any form, `errors.*`                                                              |
| `unauthorized`                                     | never shown: redirect to `/login`                                                 |

### Verified in the browser (2026-12-06, `next dev`, local Supabase)

At 360×740 in Georgian and English, and at 1280×800: wrong password → `invalid_credentials`;
seed login → calendar; signed-in `/login` → `/`; signed-out `/staff` → `/login`; day view (3
columns, horizontal scroll, grey closed time, hatched time off), week view, staff chips, date
navigation; tap on an empty slot → prefilled manual form; manual booking with invalid phone
(contextual error, values kept) then valid → back on the calendar day with the new block; sheet:
done → undo → cancel with confirm (cancelled-final text, "show cancelled (n)" toggle); service:
invalid duration (client error), price change saved and restored; working hours: touching range
10–14 + 14–20 → inline explanation + summary, valid save → "saved"; time off whole day added
(shows hatched on the calendar) and deleted; settings: profile save, max days 120 → error, 14
saved; logo upload (800×600 canvas PNG → 256 px WebP via a temporary test button, since the
browser tool can't drive the file dialog; removed afterwards) → visible in the dashboard header and
on `http://demo.localhost:3000`, then removed; staff photo upload + remove; sign out. No console
errors, no server errors. Data left: one cancelled manual booking (Giorgi, Mon 7 Dec 11:00, "ტესტ
კლიენტი") — `npm run db:reset` clears it.

Change-password card (2026-12-07, 360×740, ka + en): empty submit → `currentMissing`; mismatch →
`mismatch`; wrong current → `wrong_password`; new = current → `same_password`; a real change →
"changed" + cleared fields, then changed back to `demo-owner-pass`.

### Known UI gaps

- No real-file upload was exercised (only the canvas-generated file through the same code path);
  HEIC from iPhones depends on the browser's `createImageBitmap` support (Safari yes, Chrome no →
  `invalid_image`).
- `overlapping_ranges` from the server is effectively unreachable from the UI (client check);
  its text is wired but not seen in the browser.
- Week view has no per-staff columns (it lists; staff name per booking when unfiltered).
- Overlapping cancelled + live bookings in the day view are drawn on top of each other (live on
  top); cancelled are hidden by default for that reason.
- Day view has no drag-to-move/resize; the "now" line refreshes every 30 s.
- The date-label picker uses `HTMLInputElement.showPicker()`; very old browsers ignore the tap
  (prev/next and Today still work).

## Tests and verification

- Unit tests: `src/core/booking/status.test.ts`, `src/core/schedule/schedule.test.ts`,
  `src/server/dashboard/schemas.test.ts`, `src/server/dashboard/image.test.ts`,
  `src/server/dashboard/site-url.test.ts`, `src/server/dashboard/db-errors.test.ts`,
  `src/server/rate-limit-rules.test.ts` (`ownerSignInRules`), `src/lib/phone.test.ts`
  (`normalizeGeorgianPhone`).
- DB smoke test (2026-12-07, local Supabase, as the seed owner, same queries and RPC calls as the
  server code): sign-in and `invalid_credentials`, membership + shop read, `set_working_hours`
  (`overlapping_ranges`, round trip), `set_staff_services` (round trip, foreign id →
  `invalid_input`, rolled back), manual `create_booking` (ok, overlap → `slot_taken`, online
  source → `forbidden`), status booked → done → booked → cancelled (sets `cancelled_at`),
  cancelled → booked → `invalid_transition`, time off insert/delete and foreign shop → 42501, shop
  update ok and `slug` → 42501, Storage upload / public read / PNG rejected / owner direct upload
  rejected / remove. 30/30 passed.
- Proxy check against `next dev`: shop host unchanged; app host without cookie → 200 and no
  `Set-Cookie`; with a valid session → no `Set-Cookie`; with an expired access token →
  refreshed `sb-127-auth-token` `Set-Cookie` + `Cache-Control: no-store`; the same cookie on the
  shop host → no auth cookies touched.
- `npm run test:race` is unaffected (the manual path goes through the same `create_booking`).

## Known gaps / follow-ups

- UI gaps: see "Known UI gaps" in the UI section.
- No self-service "forgot password" (a signed-in owner can change it on /settings): the super admin creates a password-reset link
  (`ownerAccessLinkAction`, D-29). Link handling (`/auth/confirm` page + `confirmLinkAction`, `setPasswordAction`,
  `src/server/dashboard/password.ts`) is documented in super-admin.md.
- No shop switcher for owners of several shops (oldest membership wins).
- Orphaned Storage objects if the best-effort delete fails (security.md open items).
- Manual bookings for a shop the super admin deactivated return `unknown` (no dedicated error).
- Session cookies are not httpOnly (`@supabase/ssr` default); they are host-only on `app.` and
  never sent to shop domains.
