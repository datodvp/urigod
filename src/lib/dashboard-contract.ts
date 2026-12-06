/**
 * Contract between the shop owner dashboard UI (app.{root}, internal route
 * /dashboard) and its server layer. Types only, safe to import from client
 * code.
 *
 * Rules shared by every action:
 *   - The shop is never sent by the client. The server resolves it from the
 *     signed-in owner's membership (requireOwner in src/server/dashboard/owner.ts).
 *   - Queries run with the owner's own Supabase session (RLS applies) AND are
 *     filtered by that shop id.
 *   - Actions return results; they only throw on bugs. "unauthorized" means the
 *     session expired: the UI sends the user to /login.
 *   - Local dates are "YYYY-MM-DD", local times "HH:mm", in Asia/Tbilisi.
 *     Instants are ISO UTC strings.
 */
import type { LocalDate, LocalTime } from "@/core/availability/types";
import type { ShopSettings } from "@/lib/shop-settings";

export type { LocalDate, LocalTime, ShopSettings };

/** Errors any mutating action may return. */
export type CommonError = "unauthorized" | "invalid_input" | "not_found" | "unknown";

export type ActionResult<T = void, E extends string = never> =
  (T extends void ? { ok: true } : { ok: true; data: T }) | { ok: false; error: CommonError | E };

// ---------------------------------------------------------------------------
// Auth   (src/app/dashboard/actions/auth.ts)
//   signInAction({ email, password }) → ActionResult<void, "invalid_credentials" | "rate_limited" | "no_shop">
//     On success the Supabase auth cookies are set; the UI navigates to "/".
//     "no_shop": valid account but not an owner of any shop (signed out again).
//   signOutAction() → void, then redirect("/login") on the server.
// ---------------------------------------------------------------------------

export interface SignInInput {
  email: string;
  password: string;
}

export type SignInError = "invalid_credentials" | "rate_limited" | "no_shop";

// ---------------------------------------------------------------------------
// Invite / password links (Milestone 6; the super admin creates the links)
//   /auth/confirm?token_hash=…&type=invite|recovery   (page; its POST
//     confirmLinkAction verifies the one-time token, sets the session cookies
//     and redirects to /set-password; GET never uses the token, D-32). Invalid,
//     used or expired link → redirect /login?error=link_invalid.
//   setPasswordAction({ password }) → ActionResult<void, SetPasswordError>
//     (src/app/dashboard/actions/password.ts). Needs a signed-in user (the
//     link just signed them in). On ok the UI navigates to "/".
//     "no_shop": not an owner of any shop, or a platform admin (signed out again).
//     "link_required": the session was not opened by an invite / reset link in
//     the last 15 minutes (e.g. a normal password login): changing the
//     password from the dashboard isn't supported yet; ask the admin for a
//     reset link.
//     Password: PASSWORD_MIN_LENGTH chars … PASSWORD_MAX_BYTES UTF-8 bytes
//     (bcrypt limit), else "invalid_input"; "weak_password" when Supabase Auth
//     rejects it (its own minimum length / rules).
// ---------------------------------------------------------------------------

export interface SetPasswordInput {
  password: string;
}

export type SetPasswordError = "no_shop" | "rate_limited" | "weak_password" | "link_required";

/**
 * Minimum owner password length, same as supabase/config.jsonc
 * auth.minimum_password_length (8). Production should raise both to 12+
 * (docs/security.md).
 */
export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt only uses the first 72 bytes; longer passwords are refused. */
export const PASSWORD_MAX_BYTES = 72;

/** The signed-in owner's shop, shown in the dashboard shell. */
export interface OwnerShop {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  status: "active" | "inactive";
  /** Public booking site, e.g. "http://demo.localhost:3000" or "https://madmen.ge". */
  siteUrl: string;
}

// ---------------------------------------------------------------------------
// Calendar   (page loader: getCalendar in src/server/dashboard/calendar.ts)
//   URL: /?view=day|week&date=YYYY-MM-DD&staff=<id>   (defaults: day, today, all staff)
// ---------------------------------------------------------------------------

export type BookingStatus = "booked" | "done" | "cancelled" | "no_show";
export type BookingSource = "online" | "manual";

export interface CalendarQuery {
  view: "day" | "week";
  /** Day view: that day. Week view: any day of the week (weeks start Monday). */
  date: LocalDate;
  /** Omitted = all staff. */
  staffId?: string;
}

export interface CalendarStaff {
  id: string;
  name: string;
  photoUrl: string | null;
  active: boolean;
  /** Working ranges per local date in the range, for shading free/closed time. */
  hours: { date: LocalDate; start: LocalTime; end: LocalTime }[];
  /** Time off overlapping the range (ISO instants). */
  timeOff: { id: string; startAt: string; endAt: string; reason: string | null }[];
}

export interface CalendarBooking {
  id: string;
  staffId: string;
  serviceId: string;
  serviceName: string;
  customerName: string | null;
  /** E.164 or null (walk-ins may have none). */
  customerPhone: string | null;
  startAt: string;
  endAt: string;
  priceGel: number;
  status: BookingStatus;
  source: BookingSource;
}

export interface CalendarData {
  query: CalendarQuery;
  /** Local dates shown: 1 (day) or 7 (week, Monday first). */
  dates: LocalDate[];
  today: LocalDate;
  /** Staff to show (the filtered one, or all active + any inactive with bookings in range), by sort order. */
  staff: CalendarStaff[];
  /** Every booking in the range, cancelled included (UI may hide or fade them). */
  bookings: CalendarBooking[];
}

// ---------------------------------------------------------------------------
// Bookings   (src/app/dashboard/actions/bookings.ts)
//   setBookingStatusAction({ bookingId, status }) → ActionResult<void, "invalid_transition" | "slot_taken">
//     Allowed: booked → done | no_show | cancelled;  done | no_show → booked (undo).
//     cancelled is final ("invalid_transition"). Setting cancelled sets cancelled_at.
//     Rules: src/core/booking/status.ts (pure, tested).
//   createManualBookingAction(input) → ActionResult<{ id: string }, ManualBookingError>
//     Goes through public.create_booking(..., p_source => 'manual') with the
//     owner's session. Working hours / notice / grid are NOT enforced for
//     manual bookings (owner's call); overlaps always are.
// ---------------------------------------------------------------------------

export interface SetBookingStatusInput {
  bookingId: string;
  status: BookingStatus;
}

export interface ManualBookingInput {
  staffId: string;
  serviceId: string;
  date: LocalDate;
  /** Any minute, "HH:mm". */
  time: LocalTime;
  /** Optional, max 100 chars. */
  customerName?: string;
  /** Optional; Georgian mobile in any common format, normalized to E.164. */
  customerPhone?: string;
}

export type ManualBookingError =
  | "invalid_phone"
  | "slot_taken"
  | "staff_unavailable"
  | "service_unavailable"
  /** Start is more than 1 day in the past or more than 366 days ahead. */
  | "too_far"
  /** More than 200 manual bookings by this shop today. */
  | "rate_limited";

/** Options for the manual booking form (page loader getManualBookingOptions). */
export interface ManualBookingOptions {
  staff: { id: string; name: string; serviceIds: string[] }[];
  services: { id: string; name: string; durationMin: number; priceGel: number }[];
}

// ---------------------------------------------------------------------------
// Services   (src/app/dashboard/actions/services.ts)
//   saveServiceAction(input) → ActionResult<{ id: string }>   create when id is omitted
//   No delete: deactivate (active = false). Past bookings keep their snapshots.
// ---------------------------------------------------------------------------

export interface ServiceItem {
  id: string;
  name: string;
  priceGel: number;
  durationMin: number;
  sortOrder: number;
  active: boolean;
}

export interface SaveServiceInput {
  id?: string;
  /** 1–100 chars. */
  name: string;
  /** 0–99999.99, 2 decimals. */
  priceGel: number;
  /** 5–600, multiple of 5. */
  durationMin: number;
  sortOrder: number;
  active: boolean;
}

// ---------------------------------------------------------------------------
// Staff   (src/app/dashboard/actions/staff.ts)
//   saveStaffAction(input) → ActionResult<{ id: string }>         create when id is omitted
//   setStaffServicesAction({ staffId, serviceIds }) → ActionResult  (replaces the set, one transaction)
//   setWorkingHoursAction({ staffId, ranges }) → ActionResult<void, "overlapping_ranges">
//     Replaces all ranges of that staff member in one transaction. Ranges on
//     the same weekday may not overlap or touch (10–14 + 15–20 is fine;
//     10–14 + 14–20 must be entered as 10–20). Enforced in the DB too.
//   addTimeOffAction(input) → ActionResult<{ id: string }>
//   deleteTimeOffAction({ id }) → ActionResult
//   uploadStaffPhotoAction(formData: FormData{ staffId, file }) → ActionResult<{ url: string }, UploadError>
//   removeStaffPhotoAction({ staffId }) → ActionResult
//   No delete for staff: deactivate.
// ---------------------------------------------------------------------------

export interface StaffListItem {
  id: string;
  name: string;
  photoUrl: string | null;
  sortOrder: number;
  active: boolean;
}

export interface WorkingRange {
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  start: LocalTime;
  /** After start; "24:00" not allowed (max "23:59"). */
  end: LocalTime;
}

export interface TimeOffItem {
  id: string;
  startAt: string;
  endAt: string;
  reason: string | null;
}

/** Staff edit page loader (getStaffDetail). */
export interface StaffDetail extends StaffListItem {
  serviceIds: string[];
  hours: WorkingRange[];
  /** Time off that hasn't ended yet, soonest first. */
  timeOff: TimeOffItem[];
  /** All services of the shop (for the checkboxes), active and inactive. */
  allServices: { id: string; name: string; active: boolean }[];
}

export interface SaveStaffInput {
  id?: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

export interface SetStaffServicesInput {
  staffId: string;
  serviceIds: string[];
}

export interface SetWorkingHoursInput {
  staffId: string;
  ranges: WorkingRange[];
}

export interface AddTimeOffInput {
  staffId: string;
  /** Local start / end, end after start. A whole day = 00:00 → next day 00:00. */
  startDate: LocalDate;
  startTime: LocalTime;
  endDate: LocalDate;
  endTime: LocalTime;
  /** Optional, max 200 chars. */
  reason?: string;
}

// ---------------------------------------------------------------------------
// Settings   (src/app/dashboard/actions/settings.ts)
//   saveShopProfileAction(input) → ActionResult<void, "invalid_phone">
//   saveShopSettingsAction(settings: ShopSettings) → ActionResult
//   uploadLogoAction(formData: FormData{ file }) → ActionResult<{ url: string }, UploadError>
//   removeLogoAction() → ActionResult
// ---------------------------------------------------------------------------

export interface ShopProfile {
  name: string;
  address: string | null;
  /** E.164 or null. */
  phone: string | null;
  logoUrl: string | null;
}

/** Settings page loader (getShopSettingsPage). */
export interface SettingsPageData {
  profile: ShopProfile;
  settings: ShopSettings;
}

export interface SaveShopProfileInput {
  /** 1–100 chars. */
  name: string;
  /** Optional, max 200 chars. */
  address?: string;
  /** Optional; Georgian mobile or landline in E.164-able form. */
  phone?: string;
}

/**
 * Images (logo, staff photo) are resized IN THE BROWSER to max 256×256 WebP
 * before upload (canvas, no dependency, no paid image service), then sent as
 * FormData field "file". The server accepts only image/webp, ≤ 300 KB, with
 * a valid RIFF/WEBP header, and stores it in the public Storage bucket
 * "media" at {shop_id}/logo-{random}.webp or {shop_id}/staff/{staff_id}-{random}.webp.
 */
export type UploadError = "invalid_image" | "too_large";

export const UPLOAD_MAX_BYTES = 300 * 1024;
export const IMAGE_MAX_PX = 256;
