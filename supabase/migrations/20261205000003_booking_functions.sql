-- Transactional booking creation.
--
-- The Next.js server first validates the request with the TypeScript
-- availability engine (src/core/availability). This function then repeats the
-- checks that can change between "read" and "write" while holding a per-staff
-- advisory lock, so two simultaneous requests for the same staff member are
-- serialised. The bookings_no_overlap exclusion constraint is the final guard.
--
-- Rules for source = 'online' (customer self-booking):
--   shop active, staff + service active, staff performs service, minimum notice,
--   max days ahead, slot aligned to the shop's slot step, inside working hours,
--   not in time off, no overlap with other bookings including the shop buffer.
-- Rules for source = 'manual' (owner adds a walk-in / phone booking):
--   shop active, staff + service belong to the shop, no overlap. Owners may book
--   outside working hours on purpose (e.g. staying late for a regular).
--
-- Errors are raised with SQLSTATE P0001 and a stable message code that the
-- server maps to user-facing text: shop_unavailable, service_unavailable,
-- staff_unavailable, service_not_offered, customer_required, too_soon, too_far,
-- not_on_slot, outside_working_hours, staff_time_off, slot_taken, forbidden.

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

  -- Serialise all booking writes for this staff member until commit.
  perform pg_advisory_xact_lock(hashtextextended('urigod:booking:staff:' || p_staff_id::text, 0));

  if p_source = 'online' then
    if p_customer_id is null then
      raise exception 'customer_required' using errcode = 'P0001';
    end if;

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

-- Atomic fixed-window rate limiter. Returns true when the call is allowed.
create or replace function public.rate_limit_hit(p_key text, p_window_seconds int, p_max int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz :=
    to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_count int;
begin
  insert into public.rate_limits as r (key, window_start, count)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set count = r.count + 1
  returning r.count into v_count;
  return v_count <= p_max;
end;
$$;

revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;
