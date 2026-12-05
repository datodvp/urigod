# Availability engine

**Files:** `src/core/availability/{types,time,engine,index}.ts`, tests `engine.test.ts`, `time.test.ts`.
**Server wrapper:** `src/server/availability.ts`.
**Milestone:** 2. It powers all three booking paths of Milestone 3.

## Why it looks like this

The brief has three booking paths: service first, professional first, and time first. It also
has the "Any professional" option. The customer must never reach a dead end (pick a time, then
find nobody can do it). Instead of three algorithms there is **one model**:

> A booking is a **(staff, service, start)** triple. It is _feasible_ when:
>
> - the staff member performs the service (`staff_services`);
> - `start` is on the slot grid, at least `now + min_notice`, and inside the booking window;
> - `[start, start + duration)` lies inside one **merged** working range of that staff member
>   that local day;
> - it overlaps no `time_off` and no non-cancelled booking widened by `buffer_min` on each side.

Every list the UI shows (services, staff, dates, times) is a projection of the feasible triples
that match the filters chosen so far. Whatever order the customer picks in, every option shown
leads to at least one bookable triple.

Before a service is chosen (path 3, time first), "some service fits at this time" is the same as
"this staff member's **shortest** service fits". That's how `anyFeasible` handles an unset service
filter.

## Pure API (`src/core/availability/index.ts`)

```ts
computeAvailability(data: AvailabilityData, query: AvailabilityQuery, now: Date, tz = "Asia/Tbilisi"): AvailabilityResult
checkSlot(data, { staffId, serviceId, start: Date }, now, tz): { ok: true } | { ok: false; reason }
rankStaffForAny(data, { serviceId, date, time }, now, tz): string[]   // staff ids, best first
```

- `AvailabilityData` holds `settings {slotStep, minNoticeMin, maxDaysAhead, bufferMin}`, active
  `services`, active `staff` (with `serviceIds`), `workingHours` (minutes from local midnight),
  `timeOff`, and `bookings` (every non-cancelled one).
- `AvailabilityQuery = { serviceId?, staffId?, date?, time? }`. Any combination is allowed, and
  `time` is only used with `date`.
- `AvailabilityResult`:
  - `services[]` / `staff[]`: **every** active item with `available: boolean`, so the UI can show
    unavailable items greyed out. Each is computed with the _other_ filters applied.
  - `dates[]`: every day in the window. It ignores the chosen date and time, so the customer can
    switch days.
  - `slots[]`: `"HH:mm"` times on `query.date`. It ignores the chosen time.
- Invalid or unknown input (bad date, off-grid time, unknown id, date outside the window) gives
  "nothing available", not an exception. Validate at the edge (Zod in Server Actions).
- `checkSlot` reasons: `unknown_staff`, `unknown_service`, `service_not_offered`, `too_soon`,
  `too_far`, `not_on_slot`, `slot_unavailable`.
- `rankStaffForAny` returns the staff who can do the service at that exact slot, sorted by
  **fewest bookings that local day**, ties broken by `sort_order`. It returns the whole list so
  the writer can fall back if the first choice loses a race.

## Algorithm details (`engine.ts`)

- `createContext` precomputes the booking window (`bookingWindow(now, maxDaysAhead, tz)`),
  `earliestStartMs = now + minNotice`, lookup maps, and a `freeCache` keyed by `staffId|date`.
- `freeIntervals(staff, date)`:
  1. Takes that weekday's working ranges, converts them to UTC with `localToUtcMs` (DST-safe), and
     **merges overlapping or touching ranges**.
  2. Subtracts time off and bookings widened by the buffer.
  3. Returns the free UTC intervals.
- `freeMinutesAt(staff, date, minute)`: minutes free from that start (0 if before
  `earliestStartMs` or not inside a free interval). A service fits if this is ≥ its duration.
- `slotMinutes`: `0, step, 2·step, … < 1440`, so the grid is aligned to local midnight.
- `anyFeasible(filter)`: loops dates × minutes × candidate staff and returns on the first hit.
  The cost is fine at shop scale (a few staff, 14–90 days, 96 slots per day).

## Time helpers (`time.ts`)

Built on `@date-fns/tz`:

| Helper                            | What it does                                      |
| --------------------------------- | ------------------------------------------------- |
| `DEFAULT_TIMEZONE`                | `"Asia/Tbilisi"`                                  |
| `isLocalDate`, `isLocalTime`      | validate `YYYY-MM-DD` / `HH:mm`                   |
| `timeToMinutes`, `minutesToTime`  | `"HH:mm"` ↔ minutes                               |
| `addDays`                         | calendar arithmetic on local dates                |
| `weekdayOf`                       | 0 = Sunday                                        |
| `localDateOf`, `localMinutesOf`   | instant → local date / minute of day              |
| `localToUtcMs(date, minutes, tz)` | local date + minutes (may be 1440) → UTC epoch ms |
| `bookingWindow(now, days, tz)`    | local dates from today through today + days − 1   |

## Server wrapper (`src/server/availability.ts`)

- `loadAvailabilityData(shop, now)` runs parallel `adminDb()` queries, all `.eq("shop_id",
shop.id)`:
  - active services and staff;
  - staff_services;
  - working_hours (`"HH:mm:ss"` converted to minutes);
  - time_off and non-cancelled bookings, limited to the window.
    It maps the rows into `AvailabilityData`.
- `getAvailability({ shopId, serviceId?, staffId?, date?, time? })` loads the data and calls
  `computeAvailability`. It's used by `getAvailabilityAction`.
- Booking writes (`src/server/bookings.ts#createOnlineBooking`) call `checkSlot` / `rankStaffForAny`
  on fresh data before calling the SQL `create_booking()`. See `features/customer-booking.md`.

## Engine vs. SQL: keep them in sync

`public.create_booking()` repeats the time rules in SQL and is the **authority**. The engine is
for UX: it lists options and gives friendly early errors. If you change a rule, change both, plus
the tests in `engine.test.ts`.

**Known mismatch:** the engine merges _touching_ working ranges, so a 45-minute service may span
11:30–12:15 when one range ends at 12:00 and the next starts at 12:00. SQL requires the booking
to fit inside **one** `working_hours` row, so such a booking is rejected with
`outside_working_hours` (the UI shows a generic "slot unavailable" error). Seed data has no
touching ranges (გიორგი has a real gap 14–15). Fix it in a future migration, or forbid touching
ranges in the dashboard (Milestone 4). It's tracked in roadmap.md.

## Tests

`engine.test.ts` covers:

- the three paths and their combinations;
- shortest-service logic;
- notice, window, grid, buffer, time off, and back-to-back bookings;
- merged ranges;
- `checkSlot` reasons;
- `rankStaffForAny` ordering and ties;
- DST-safe conversions (`time.test.ts`).
