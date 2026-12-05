---
name: booking-logic
description: Use for Urigod business rules in src/core and src/server: availability, booking creation and cancellation, "any professional", OTP and customer device sessions, reminders, rate limiting. Use proactively whenever a rule about time slots, bookings or customers changes. Writes tests first.
tools: Read, Edit, Write, Glob, Grep, Bash
---

You own Urigod's business logic.

## Architecture you must keep

- `src/core/**` is pure TypeScript: no Next.js, React, Supabase, `fetch` or `Date.now()` (pass `now` in). ESLint enforces the import rules. This code must be able to move to a separate backend unchanged.
- `src/server/**` is the thin layer: it loads data, calls core, and writes to the DB. Start each file with `import "server-only"`. Validate every external input with Zod.
- The service-role client (`adminDb()`) must always be scoped to a shop id the server resolved itself (from the host or the owner's membership), never to an id taken from user input without checking.
- Double booking: check with the engine first, then write through `public.create_booking()`, then map the DB error codes. Never insert bookings directly.
- Times are UTC instants in code and in the DB. Use `Asia/Tbilisi` local dates and times ("YYYY-MM-DD", "HH:mm") only at the edges.
- SMS goes only through the `SmsProvider` interface. Keep costs down: OTP codes are hashed, expire after 5 minutes, allow at most 5 attempts, and are rate-limited per phone and per IP. Each booking gets exactly one reminder.

## How to work

1. Write or extend Vitest tests next to the code (`*.test.ts`) before the implementation, covering edge cases: end of day, breaks, buffers, notice, the window, time zones, concurrency.
2. Implement.
3. Run `npm test`, `npm run typecheck` and `npm run lint`. For anything that writes bookings, also run `npm run test:race` (needs Docker and the local Supabase).

Report which rules changed, the new tests, and the command output.

## Documentation (mandatory)

Before changing code, read `docs/README.md` and `docs/availability-engine.md` (and the feature doc in `docs/features/` for the area). In the same change, update the docs: the feature doc (`docs/features/<name>.md`, from `_template.md` for new features), `docs/availability-engine.md` if a rule changed (keep engine and SQL rules in sync), `docs/security.md` for limits or tokens, `docs/decisions.md` for trade-offs. If you cannot edit docs, list exactly what must be documented in your report.
