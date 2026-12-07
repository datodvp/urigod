# Urigod documentation index

This folder is written for AI sessions and developers who need to understand what is implemented
and how. Keep it current: see the documentation rule in `/CLAUDE.md`.

| Doc                                                          | Read it when you…                                                                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)                           | need the big picture: layers, request flow, host routing, i18n, folder map, conventions |
| [data-model.md](data-model.md)                               | touch the database: tables, constraints, RLS, SQL functions, migrations, seed           |
| [availability-engine.md](availability-engine.md)             | change anything about time slots, availability or "any professional"                    |
| [security.md](security.md)                                   | touch auth, OTP, sessions, tokens, rate limits, permissions, or anything public         |
| [decisions.md](decisions.md)                                 | want to know why something is the way it is (decision log)                              |
| [roadmap.md](roadmap.md)                                     | want milestone status, open items and what comes next                                   |
| [deployment.md](deployment.md)                               | set up production: Supabase, Vercel, monitoring, the SMS provider slot                  |
| [features/customer-booking.md](features/customer-booking.md) | work on the customer booking site (Milestone 3)                                         |
| [features/shop-dashboard.md](features/shop-dashboard.md)     | work on the shop owner dashboard (Milestone 4)                                          |
| [features/reminders.md](features/reminders.md)               | work on reminder SMS, the cron route or pg_cron → app calls (Milestone 5)               |
| [features/super-admin.md](features/super-admin.md)           | work on the super admin, owner invite / password links or custom domains (Milestone 6)  |
| [features/_template.md](features/_template.md)               | document a new feature (copy it)                                                        |

The original product brief is summarized in `roadmap.md` (milestones) and `/CLAUDE.md` (hard
rules). Setup instructions for humans are in `/README.md`.
