@AGENTS.md

# Urigod: guide for AI sessions

Urigod is a white-label online booking SaaS for barbershops and beauty salons in Georgia.
It has one Next.js 16 app, one Supabase (Postgres) database, and many shops. Each shop is served on
its own domain. Georgian is the default language, English the second. Money is ₾ (GEL), the time
zone is `Asia/Tbilisi`, and phones are Georgian mobiles (+995 5XX XXX XXX).

**Read `docs/README.md` first.** It indexes the documentation of everything that is implemented:
architecture, data model, availability engine, each feature, security, decisions and roadmap.
Read the doc for the area you are about to change before you change it.

## Documentation rule (mandatory)

The user wants every session to be able to pick up the project from the docs alone. So:

1. **Every feature or meaningful change updates the docs in the same commit.** A task is not done
   until the docs describe what was built.
   - New feature: create `docs/features/<feature-name>.md` from `docs/features/_template.md`.
     Cover the specification (what it does, for whom, rules), the context (why, which part of the
     brief), and the technical details (files, functions, data flow, DB objects, error codes,
     limits, tests, known gaps).
   - Changed feature: update its `docs/features/*.md`.
   - Schema, RLS or SQL function change: update `docs/data-model.md`.
   - Architecture or convention change: update `docs/architecture.md`.
   - Security-relevant change (auth, limits, tokens, permissions): update `docs/security.md`.
   - A decision with trade-offs, or a deviation from the brief: add an entry to `docs/decisions.md`.
   - Milestone progress and open items: update `docs/roadmap.md`. The checklist in `README.md`
     must stay in sync with it.
2. Write for an AI reader. Use exact file paths, function names, table and column names, and error
   codes. Say why, not only what. Keep it current: delete or fix statements that are no longer
   true rather than appending contradictions.
3. When you delegate to a subagent, tell it to report what to document, or to update the docs
   itself.

## Commands

| Command                                                                      | Purpose                                                                                                           |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run dev`                                                            | Dev server. Use `npm.cmd` in PowerShell, because script execution is disabled for `npm.ps1`.                      |
| `npm test` / `npm run typecheck` / `npm run lint` / `npx prettier --check .` | Quality gates. All must pass before committing.                                                                   |
| `npm run db:start` / `db:reset` / `db:types`                                 | Local Supabase in Docker: start it; rebuild from migrations + seed; regenerate `src/server/db/database.types.ts`. |
| `npm run test:race`                                                          | 8 parallel bookings for one slot; exactly 1 must succeed. Run it after touching the booking write path.           |
| `npm run build`                                                              | Production build.                                                                                                 |

Local URLs: shop `http://demo.localhost:3000`, dashboard `http://app.localhost:3000`, admin
`http://admin.localhost:3000`, landing `http://localhost:3000`, Supabase Studio
`http://127.0.0.1:54323`. In development, SMS codes are printed to the dev-server console as
`[SMS to +995…] … კოდია 1234`.

## Hard rules (from the brief)

- The stack is fixed: Next.js App Router + TypeScript strict + Tailwind, Supabase, Vercel, Zod,
  Vitest, next-intl. Don't add paid services or dependencies without asking the user.
- `src/core/**` stays pure: no Next.js, React, Supabase, I/O or `Date.now()`. ESLint enforces it.
- Every shop-data table has `shop_id` + RLS. The anon role has no grants. Public pages use the
  service-role client, always scoped to the shop resolved from the request Host header.
- Bookings are written only through `public.create_booking()` (advisory lock + re-check). The
  `bookings_no_overlap` exclusion constraint must never be weakened.
- Never edit an applied migration. Add a new one.
- Keep SMS cost minimal: OTP only when needed, one reminder per booking, no confirmation SMS.
- Out of scope for v1: marketplace, payments, reviews, galleries, loyalty, native apps, staff
  logins, statistics, Russian, chat.
- Ask the user when something is unclear or has real trade-offs. Don't commit or push unless asked.

## Windows environment gotchas

- The Docker CLI may be missing from PATH. Prepend `C:\Program Files\Docker\Docker\resources\bin`.
  Docker Desktop must be running for anything that touches the database.
- PowerShell 5.1 `Get-Content` / `Set-Content` corrupt UTF-8 (Georgian text turns into mojibake).
  Edit files with the Edit/Write tools or Node, never with PS 5.1 read-modify-write.
- `python` is the Windows Store stub. Use Node for scripts.
- `next dev` rewrites the managed block in `AGENTS.md`. Commit it as-is.
