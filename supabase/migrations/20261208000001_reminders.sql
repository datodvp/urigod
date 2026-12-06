-- Milestone 5: reminder SMS + housekeeping.
--
-- * claim_due_reminders(): the app's cron route (service role) atomically claims
--   bookings whose reminder is due and gets back everything needed for the SMS.
--   Claim-before-send = at-most-once: a booking is never reminded twice; a failed
--   send is logged by the app, not retried (D-26).
-- * cleanup_expired(): deletes expired OTP codes, old rate-limit windows and
--   expired device sessions.
-- * pg_cron + pg_net: every 5 minutes the database POSTs to the app's
--   /api/cron/reminders route (URL and bearer secret come from Vault, never from
--   this file); once a day it runs cleanup_expired() (D-25).

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------------
-- 1. claim_due_reminders
-- ---------------------------------------------------------------------------

-- A booking is due when:
--   status = 'booked', no reminder yet, a Georgian mobile phone, the shop is
--   active, reminders are on for the shop (reminder_before_min > 0), it hasn't
--   started, start_at - reminder_before <= now(), and it was created no later
--   than start_at - reminder_before (a booking made inside the window gets no
--   reminder: the customer has just booked, so the SMS would be wasted).
--
-- The candidate scan uses bookings_reminder_due_idx (start_at) WHERE
-- status = 'booked' AND reminder_sent_at IS NULL: start_at is bounded to
-- (now(), now() + 2880 min], 2880 being the max reminder_before_min allowed by
-- shop_settings_valid().
--
-- FOR UPDATE OF b SKIP LOCKED: two concurrent callers never claim the same row,
-- and a booking that an owner is updating right now is simply picked up by the
-- next run. Under READ COMMITTED, a row that changed after the statement's
-- snapshot is re-checked against the WHERE clause once locked.
--
-- language sql (not plpgsql) so the OUT column names can't clash with table
-- columns.
create or replace function public.claim_due_reminders(p_limit int default 100)
returns table (
  booking_id         uuid,
  shop_id            uuid,
  shop_name          text,
  shop_slug          text,
  shop_custom_domain text,
  start_at           timestamptz,
  service_name       text,
  staff_name         text,
  customer_phone     text,
  cancel_token       text
)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select b.id
    from public.bookings b
    join public.shops s on s.id = b.shop_id
    where b.status = 'booked'
      and b.reminder_sent_at is null
      and b.customer_phone ~ '^\+9955[0-9]{8}$'
      and s.status = 'active'
      and (s.settings->>'reminder_before_min')::int > 0
      and b.start_at > now()
      and b.start_at <= now() + interval '2880 minutes'
      and b.start_at - make_interval(mins => (s.settings->>'reminder_before_min')::int) <= now()
      and b.created_at <= b.start_at - make_interval(mins => (s.settings->>'reminder_before_min')::int)
    order by b.start_at, b.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update of b skip locked
  ),
  claimed as (
    update public.bookings b
    set reminder_sent_at = now()
    from due
    where b.id = due.id
      and b.reminder_sent_at is null
    returning b.id, b.shop_id, b.staff_id, b.service_id, b.start_at, b.customer_phone,
              b.cancel_token
  )
  select c.id, c.shop_id, s.name, s.slug, s.custom_domain, c.start_at, sv.name, st.name,
         c.customer_phone, c.cancel_token
  from claimed c
  join public.shops s on s.id = c.shop_id
  join public.services sv on sv.id = c.service_id
  join public.staff st on st.id = c.staff_id
  order by c.start_at, c.id;
$$;

revoke all on function public.claim_due_reminders(int) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(int) to service_role;

-- ---------------------------------------------------------------------------
-- 2. cleanup_expired
-- ---------------------------------------------------------------------------

-- Retention:
--   otp_codes          created more than 1 day ago (codes live 5 minutes; the
--                      day keeps recent rows for debugging / abuse review)
--   rate_limits        window_start older than 2 days (the longest window is
--                      1 day, so no live counter is touched)
--   customer_sessions  expires_at < now()
create or replace function public.cleanup_expired()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_otp      bigint;
  v_rate     bigint;
  v_sessions bigint;
begin
  delete from public.otp_codes where created_at < now() - interval '1 day';
  get diagnostics v_otp = row_count;

  delete from public.rate_limits where window_start < now() - interval '2 days';
  get diagnostics v_rate = row_count;

  delete from public.customer_sessions where expires_at < now();
  get diagnostics v_sessions = row_count;

  return jsonb_build_object(
    'otp_codes', v_otp,
    'rate_limits', v_rate,
    'customer_sessions', v_sessions
  );
end;
$$;

revoke all on function public.cleanup_expired() from public, anon, authenticated;
grant execute on function public.cleanup_expired() to service_role;

-- ---------------------------------------------------------------------------
-- 3. trigger_reminder_job (called by pg_cron only)
-- ---------------------------------------------------------------------------

-- Reads Vault secrets 'reminder_job_url' and 'reminder_job_secret'. If either is
-- missing (e.g. a fresh project before setup), it does nothing and returns null.
-- Otherwise it queues an async POST via pg_net and returns the request id
-- (results land in net._http_response, kept ~6 h by pg_net).
create or replace function public.trigger_reminder_job()
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_url    text;
  v_secret text;
begin
  select ds.decrypted_secret into v_url
  from vault.decrypted_secrets ds where ds.name = 'reminder_job_url';

  select ds.decrypted_secret into v_secret
  from vault.decrypted_secrets ds where ds.name = 'reminder_job_secret';

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    return null;
  end if;

  return net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    timeout_milliseconds := 30000
  );
end;
$$;

-- No API role may call it (it would let a caller trigger the job and, worse, it
-- reads Vault). pg_cron runs it as postgres (the owner).
revoke all on function public.trigger_reminder_job() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Schedules (idempotent: unschedule by name first)
-- ---------------------------------------------------------------------------

select cron.unschedule(j.jobid)
from cron.job j
where j.jobname in ('urigod-reminders', 'urigod-cleanup');

select cron.schedule('urigod-reminders', '*/5 * * * *', 'select public.trigger_reminder_job()');
select cron.schedule('urigod-cleanup', '0 3 * * *', 'select public.cleanup_expired()');
