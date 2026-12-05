-- Security hardening (review findings).
--   1. Customer device sessions are bound to one shop.
--   2. Shop settings must contain every key (missing key -> check fails).
--   3. cancel_booking_by_token: a missing cancel_cutoff_min can never skip the cutoff.
--   4. create_booking: per-customer cap on upcoming online bookings.

-- ---------------------------------------------------------------------------
-- 1. customer_sessions.shop_id
-- Existing rows are dev data only; customers simply log in again.
-- ---------------------------------------------------------------------------
delete from public.customer_sessions;

alter table public.customer_sessions
  add column shop_id uuid not null references public.shops (id) on delete cascade;

create index customer_sessions_shop_idx on public.customer_sessions (shop_id);

-- ---------------------------------------------------------------------------
-- 2. shop_settings_valid: every key is required; never returns null.
-- ---------------------------------------------------------------------------
create or replace function public.shop_settings_valid(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(s) = 'object'
    and s ?& array['slot_step', 'min_notice_min', 'max_days_ahead', 'buffer_min',
                   'cancel_cutoff_min', 'reminder_before_min', 'default_locale']
    and (s->>'slot_step')::int in (15, 30)
    and (s->>'min_notice_min')::int between 0 and 10080
    and (s->>'max_days_ahead')::int between 1 and 90
    and (s->>'buffer_min')::int between 0 and 120
    and (s->>'cancel_cutoff_min')::int between 0 and 10080
    and (s->>'reminder_before_min')::int between 0 and 2880
    and (s->>'default_locale') in ('ka', 'en'),
    false
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. cancel_booking_by_token: same signature and error codes
--    (not_found, already_cancelled, too_late). Missing cutoff defaults to 120.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_booking_by_token(p_shop_id uuid, p_token text)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_cutoff  int;
begin
  select * into v_booking
  from public.bookings
  where cancel_token = p_token and shop_id = p_shop_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled' using errcode = 'P0001';
  end if;

  if v_booking.status <> 'booked' then
    raise exception 'too_late' using errcode = 'P0001';
  end if;

  select (s.settings->>'cancel_cutoff_min')::int into v_cutoff
  from public.shops s
  where s.id = p_shop_id;

  v_cutoff := coalesce(v_cutoff, 120);

  if now() > v_booking.start_at - make_interval(mins => v_cutoff) then
    raise exception 'too_late' using errcode = 'P0001';
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = now()
  where id = v_booking.id
  returning * into v_booking;

  return v_booking;
end;
$$;

revoke all on function public.cancel_booking_by_token(uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_booking_by_token(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. create_booking: per-customer cap.
--
-- Same signature, grants and checks as 20261205000003_booking_functions.sql
-- (see that file for the full rule list), plus:
--   For source = 'online', a customer may hold at most 3 upcoming online
--   bookings (status = 'booked' and start_at > now()) per shop; bookings the
--   owner added manually don't count. A 4th raises
--   P0001 'too_many_bookings'. Manual (owner) bookings are not capped.
--   The check runs under a per-customer advisory lock so parallel requests
--   cannot exceed the cap. Lock order is always customer -> staff.
--
-- Error codes (P0001): shop_unavailable, service_unavailable, staff_unavailable,
-- service_not_offered, customer_required, too_many_bookings, too_soon, too_far,
-- not_on_slot, outside_working_hours, staff_time_off, slot_taken, forbidden.
-- ---------------------------------------------------------------------------
create or replace function public.create_booking(
  p_shop_id        uuid,
  p_staff_id       uuid,
  p_service_id     uuid,
  p_start_at       timestamptz,
  p_source         text,
  p_customer_id    uuid default null,
  p_customer_name  text default null,
  p_customer_phone text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_tz constant text := 'Asia/Tbilisi';
  v_shop        public.shops;
  v_service     public.services;
  v_end         timestamptz;
  v_buffer      interval := interval '0';
  v_local_start timestamp;
  v_local_end   timestamp;
  v_step        int;
  v_row         public.bookings;
begin
  if p_source is null or p_source not in ('online', 'manual') then
    raise exception 'invalid_source' using errcode = '22023';
  end if;

  -- Called with a user JWT (dashboard) -> must be an owner of this shop, and may
  -- only create manual bookings. Service-role calls (server) have no auth.uid().
  if (select auth.uid()) is not null then
    if not public.has_shop_access(p_shop_id) or p_source <> 'manual' then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
  end if;

  select * into v_shop from public.shops where id = p_shop_id;
  if not found or v_shop.status <> 'active' then
    raise exception 'shop_unavailable' using errcode = 'P0001';
  end if;

  select * into v_service from public.services
  where id = p_service_id and shop_id = p_shop_id and active;
  if not found then
    raise exception 'service_unavailable' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.staff
    where id = p_staff_id and shop_id = p_shop_id and active
  ) then
    raise exception 'staff_unavailable' using errcode = 'P0001';
  end if;

  v_end := p_start_at + make_interval(mins => v_service.duration_min);

  if p_source = 'online' then
    if p_customer_id is null then
      raise exception 'customer_required' using errcode = 'P0001';
    end if;

    -- Lock order: customer lock first, then staff lock (always), so two
    -- transactions can never wait on each other in opposite order.
    perform pg_advisory_xact_lock(hashtextextended('urigod:booking:customer:' || p_customer_id::text, 0));

    if (
      select count(*) from public.bookings b
      where b.shop_id = p_shop_id
        and b.customer_id = p_customer_id
        and b.status = 'booked'
        and b.source = 'online'
        and b.start_at > now()
    ) >= 3 then
      raise exception 'too_many_bookings' using errcode = 'P0001';
    end if;
  end if;

  -- Serialise all booking writes for this staff member until commit.
  perform pg_advisory_xact_lock(hashtextextended('urigod:booking:staff:' || p_staff_id::text, 0));

  if p_source = 'online' then
    if not exists (
      select 1 from public.staff_services
      where staff_id = p_staff_id and service_id = p_service_id
    ) then
      raise exception 'service_not_offered' using errcode = 'P0001';
    end if;

    if p_start_at < now() + make_interval(mins => (v_shop.settings->>'min_notice_min')::int) then
      raise exception 'too_soon' using errcode = 'P0001';
    end if;

    v_local_start := p_start_at at time zone c_tz;
    v_local_end   := v_end at time zone c_tz;

    -- Bookable local days: today .. today + (max_days_ahead - 1).
    if v_local_start::date >= (now() at time zone c_tz)::date
                              + (v_shop.settings->>'max_days_ahead')::int then
      raise exception 'too_far' using errcode = 'P0001';
    end if;

    -- Slots are aligned to the slot step counted from local midnight.
    v_step := (v_shop.settings->>'slot_step')::int;
    if extract(second from v_local_start) <> 0
       or (extract(hour from v_local_start)::int * 60
           + extract(minute from v_local_start)::int) % v_step <> 0 then
      raise exception 'not_on_slot' using errcode = 'P0001';
    end if;

    if not exists (
      select 1 from public.working_hours w
      where w.staff_id = p_staff_id
        and w.weekday = extract(dow from v_local_start)::int
        and v_local_start::date + w.start_time <= v_local_start
        and v_local_start::date + w.end_time   >= v_local_end
    ) then
      raise exception 'outside_working_hours' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.time_off t
      where t.staff_id = p_staff_id
        and tstzrange(t.start_at, t.end_at, '[)') && tstzrange(p_start_at, v_end, '[)')
    ) then
      raise exception 'staff_time_off' using errcode = 'P0001';
    end if;

    v_buffer := make_interval(mins => (v_shop.settings->>'buffer_min')::int);
  end if;

  if exists (
    select 1 from public.bookings b
    where b.staff_id = p_staff_id
      and b.status <> 'cancelled'
      and tstzrange(b.start_at - v_buffer, b.end_at + v_buffer, '[)')
          && tstzrange(p_start_at, v_end, '[)')
  ) then
    raise exception 'slot_taken' using errcode = 'P0001';
  end if;

  insert into public.bookings (
    shop_id, staff_id, service_id, customer_id, customer_name, customer_phone,
    price_gel, duration_min, start_at, end_at, status, source
  ) values (
    p_shop_id, p_staff_id, p_service_id, p_customer_id,
    nullif(btrim(p_customer_name), ''), nullif(btrim(p_customer_phone), ''),
    v_service.price_gel, v_service.duration_min, p_start_at, v_end, 'booked', p_source
  )
  returning * into v_row;

  return v_row;
exception
  when exclusion_violation then
    raise exception 'slot_taken' using errcode = 'P0001';
end;
$$;

revoke all on function public.create_booking(uuid, uuid, uuid, timestamptz, text, uuid, text, text) from public, anon;
grant execute on function public.create_booking(uuid, uuid, uuid, timestamptz, text, uuid, text, text)
  to authenticated, service_role;
