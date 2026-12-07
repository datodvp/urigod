-- Explicit table grants for the API roles (found on the first production deploy).
--
-- The earlier migrations relied on Supabase's default privileges: tables
-- created in public got ALL for anon / authenticated / service_role, and the
-- migrations only revoked what a role must not have (20261205000002_rls.sql,
-- 20261209000002_admin_hardening.sql). The local CLI stack still applies those
-- defaults, but new hosted projects no longer grant anything on public tables
-- to the API roles. In production the service role (public booking pages,
-- admin, reminders) and signed-in owners (dashboard, RLS) therefore had no
-- table privileges at all: "permission denied for table shops" (42501).
--
-- This migration grants exactly what the local database has (verified with
-- has_table_privilege on both), so it changes nothing locally and makes
-- production match. RLS still decides which rows a role sees.

-- service_role: server-side client (adminDb()), bypasses RLS. The app never
-- truncates, so only DML.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- authenticated: shop owners through userDb(), limited by RLS policies.
grant select on public.shops to authenticated;
grant update (name, logo_url, address, phone, settings) on public.shops to authenticated;

grant select on public.shop_members to authenticated;

grant select on public.bookings to authenticated;
grant update (status, cancelled_at, customer_name, customer_phone) on public.bookings to authenticated;

grant select on public.customers to authenticated;

grant select, insert, update, delete on
  public.services, public.staff, public.staff_services, public.working_hours, public.time_off
  to authenticated;

-- anon: nothing (unchanged; public pages use the service role).
-- Server-only tables (otp_codes, customer_sessions, rate_limits, platform_admins,
-- job_heartbeats): service_role only, as before.

-- Future tables and sequences created by postgres (migrations): the service
-- role gets DML automatically, like locally. anon / authenticated still get
-- nothing by default (D-33): every new table must grant them explicitly.
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to service_role;
