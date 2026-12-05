# <Feature name>

**Status:** planned | in progress | done (commit `<sha>`) · **Milestone:** <n> · **Last updated:** <YYYY-MM-DD>

## Specification

What it does, for whom, and the exact rules. Write it so that someone could re-implement the
feature from this section alone:

- user-visible behaviour and every branch (happy path, errors, empty states);
- business rules with exact numbers (limits, time windows, defaults);
- languages and copy keys (`messages/*.json` namespace).

## Context

Why it exists, which part of the brief it covers, and decisions or deviations (link
`docs/decisions.md` entries).

## Technical details

- **Files:** list each file with a one-line role.
- **Entry points:** routes, Server Actions, SQL functions (with signatures).
- **Data flow:** request → layers → DB → response.
- **DB objects:** tables, columns, constraints, migrations.
- **Error codes:** code → meaning → UI text key.
- **Limits and security:** rate limits, auth, scoping.

## Tests and verification

Unit tests (file names), scripts, and the manual browser checks that were done.

## Known gaps / follow-ups

Anything not done, with where it's tracked (`docs/roadmap.md`).
