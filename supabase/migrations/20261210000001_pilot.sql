-- Milestone 7 (pilot polish): reminder job heartbeat.
--
-- POST /api/cron/reminders upserts ("reminders", now()) after every run that
-- passed auth and config checks. The admin layout and GET /api/health read it
-- to tell whether pg_cron → pg_net → the app still works (src/server/heartbeat.ts,
-- src/lib/pilot-contract.ts). Service role only: RLS on, no policies, no grants
-- for anon / authenticated (default privileges are already revoked in
-- 20261209000002_admin_hardening.sql; the revoke below is explicit anyway).

create table public.job_heartbeats (
  job        text primary key check (job in ('reminders')),
  last_ok_at timestamptz not null
);

alter table public.job_heartbeats enable row level security;

revoke all on public.job_heartbeats from public, anon, authenticated;
grant select, insert, update on public.job_heartbeats to service_role;

comment on table public.job_heartbeats is
  'Last successful run per scheduled job (written by the app with the service role). Stale > 15 min = alert.';
