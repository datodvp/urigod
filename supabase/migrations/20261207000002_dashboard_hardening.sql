-- Milestone 4 security review (DB side).
--
-- Owners hold their own JWT and the publishable key in the browser, so they can
-- call PostgREST / RPC directly with any arguments. Only grants, RLS, CHECKs and
-- SQL functions bind them; the TypeScript checks are UX.
--
--   1. create_booking: a user-JWT caller may not pass p_customer_id (linking a
--      foreign customer would expose their phone via customers_select), and
--      manual bookings must start within now() - 1 day .. now() + 366 days.
--   2. bookings.customer_phone and customers.phone must be Georgian mobiles
--      (they receive SMS). shops.phone stays generic E.164 (landlines).
--   3. shops.logo_url / staff.photo_url must point into the media bucket under
--      the row's own shop folder, as a .webp file.
--   4. bookings_status_guard: becoming cancelled always stamps now().

-- ---------------------------------------------------------------------------
-- 1. create_booking
--
-- Same signature, grants, lock order and checks as
-- 20261206000002_security_hardening.sql, plus:
--   * auth.uid() not null and p_customer_id not null -> P0001 'forbidden'.
--     The dashboard never links customers; only the server (service role,
--     after OTP) does.
--   * p_source = 'manual': p_start_at must be within
--     [now() - 1 day, now() + 366 days], else P0001 'too_far'. Walk-ins entered
--     slightly late stay possible; typos years away are rejected.
--
-- Error codes (P0001): shop_unavailable, service_unavailable, staff_unavailable,
-- service_not_offered, customer_required, too_many_bookings, too_soon, too_far,
-- not_on_slot, outside_working_hours, staff_time_off, slot_taken, forbidden.
-- (22023 invalid_source.) A bookings CHECK violation (e.g. a non-mobile
-- customer phone) surfaces as 23514.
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

  -- Called with a user JWT (dashboard) -> must be an owner of this shop, may
  -- only create manual bookings, and may not link a customer record.
  -- Service-role calls (server) have no auth.uid().
  if (select auth.uid()) is not null then
    if not public.has_shop_access(p_shop_id)
       or p_source <> 'manual'
       or p_customer_id is not null then
      raise exception 'forbidden' using errcode = 'P0001';
    end if;
  end if;

  if p_source = 'manual'
     and (p_start_at < now() - interval '1 day'
          or p_start_at > now() + interval '366 days') then
    raise exception 'too_far' using errcode = 'P0001';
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

-- ---------------------------------------------------------------------------
-- 2. Georgian mobiles only where SMS goes out.
--
-- Every writer already normalises with src/lib/phone.ts#normalizeGeorgianMobile
-- (OTP flow -> customers, online booking snapshot = customers.phone, dashboard
-- manual booking). The older generic E.164 CHECKs stay; these narrow them.
-- Existing rows comply (checked before writing this migration).
-- ---------------------------------------------------------------------------
alter table public.bookings
  add constraint bookings_customer_phone_ge_mobile
  check (customer_phone is null or customer_phone ~ '^\+9955[0-9]{8}$');

alter table public.customers
  add constraint customers_phone_ge_mobile
  check (phone ~ '^\+9955[0-9]{8}$');

-- ---------------------------------------------------------------------------
-- 3. Image URLs must point into our media bucket, own shop folder, .webp.
--
-- Matches what src/server/dashboard/uploads.ts stores
-- (getPublicUrl: <SUPABASE_URL>/storage/v1/object/public/media/<path>, with
-- path {shop_id}/logo-<hex>.webp or {shop_id}/staff/<staff_id>-<hex>.webp).
-- Path segments are [A-Za-z0-9_-]+ separated by '/', so '..', '//', query
-- strings and fragments are impossible. The host is not pinned (the DB does
-- not know the project URL); see docs/security.md.
-- ---------------------------------------------------------------------------
alter table public.shops
  add constraint shops_logo_url_media
  check (
    logo_url is null
    or logo_url ~ ('^https?://[^/?#]+/storage/v1/object/public/media/'
                   || id::text || '/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*\.webp$')
  );

alter table public.staff
  add constraint staff_photo_url_media
  check (
    photo_url is null
    or photo_url ~ ('^https?://[^/?#]+/storage/v1/object/public/media/'
                    || shop_id::text || '/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*\.webp$')
  );

-- ---------------------------------------------------------------------------
-- 4. bookings_status_guard: same transitions as 20261207000001_dashboard.sql.
-- cancelled_at: now() when a booking becomes cancelled (a caller-supplied
-- value is ignored), frozen while it stays cancelled, null otherwise.
-- The trigger itself is unchanged and keeps calling this function.
-- ---------------------------------------------------------------------------
create or replace function public.bookings_status_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if not (
      (old.status = 'booked' and new.status in ('done', 'no_show', 'cancelled'))
      or (old.status in ('done', 'no_show') and new.status = 'booked')
    ) then
      raise exception 'invalid_transition' using errcode = 'P0001';
    end if;
  end if;

  if new.status = 'cancelled' then
    if old.status = 'cancelled' then
      new.cancelled_at := old.cancelled_at;
    else
      new.cancelled_at := now();
    end if;
  else
    new.cancelled_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.bookings_status_guard() from public, anon, authenticated;
