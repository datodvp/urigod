-- Milestone 4: shop owner dashboard.
--   1. working_hours_no_overlap: ranges of one staff member on one weekday may
--      neither overlap nor touch (inclusive ranges).
--   2. set_working_hours(staff, ranges): replace a staff member's week in one
--      transaction.
--   3. set_staff_services(staff, service_ids): replace the service set.
--   4. bookings_status_guard: allowed status transitions + cancelled_at.
--   5. Storage bucket "media" (public read, server-only writes).
--
-- Both RPCs are SECURITY INVOKER: an owner calling them with their own JWT is
-- subject to RLS exactly as if they wrote the tables directly, so they can only
-- ever touch their own shop. Error codes (P0001 message) are a contract with
-- src/server/dashboard; do not rename them.

-- ---------------------------------------------------------------------------
-- 1. working_hours_no_overlap
--
-- The availability engine merges touching ranges (10-14 + 14-20 = 10-20) while
-- create_booking() requires a booking to fit inside ONE row. Forbidding
-- touching ranges removes that mismatch: '[]' (inclusive) ranges make
-- 10:00-14:00 and 14:00-20:00 conflict, so the owner must enter 10:00-20:00.
-- A fixed dummy date turns the times into timestamps for tsrange.
-- ---------------------------------------------------------------------------
alter table public.working_hours
  add constraint working_hours_no_overlap exclude using gist (
    staff_id with =,
    weekday with =,
    tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time, '[]') with &&
  );

-- ---------------------------------------------------------------------------
-- 2. set_working_hours
--
-- p_ranges: jsonb array (0..50 items) of {"weekday": 0-6, "start": "HH:mm",
-- "end": "HH:mm"}, end > start, times 00:00..23:59. An empty array clears the
-- week. Errors (P0001): not_found, invalid_input, overlapping_ranges.
-- ---------------------------------------------------------------------------
create or replace function public.set_working_hours(p_staff_id uuid, p_ranges jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_shop_id uuid;
  c_time constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if p_staff_id is null
     or p_ranges is null
     or jsonb_typeof(p_ranges) <> 'array'
     or jsonb_array_length(p_ranges) > 50 then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_ranges) e
    -- coalesce: a missing key yields null, which must count as invalid.
    where coalesce(
      jsonb_typeof(e) <> 'object'
      or jsonb_typeof(e->'weekday') <> 'number'
      or (e->>'weekday') !~ '^[0-6]$'
      or jsonb_typeof(e->'start') <> 'string'
      or jsonb_typeof(e->'end') <> 'string'
      or (e->>'start') !~ c_time
      or (e->>'end') !~ c_time
      -- CASE guarantees the casts only run on well-formed strings.
      or case when (e->>'start') ~ c_time and (e->>'end') ~ c_time
              then (e->>'end')::time <= (e->>'start')::time
              else true end,
      true
    )
  ) then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  -- RLS: an owner sees only their own shop's staff. The row lock serialises
  -- concurrent replacements for the same staff member.
  select s.shop_id into v_shop_id
  from public.staff s
  where s.id = p_staff_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  delete from public.working_hours where staff_id = p_staff_id;

  begin
    insert into public.working_hours (shop_id, staff_id, weekday, start_time, end_time)
    select v_shop_id, p_staff_id, (e->>'weekday')::smallint, (e->>'start')::time, (e->>'end')::time
    from jsonb_array_elements(p_ranges) e;
  exception
    when exclusion_violation then
      raise exception 'overlapping_ranges' using errcode = 'P0001';
  end;
end;
$$;

revoke all on function public.set_working_hours(uuid, jsonb) from public, anon;
grant execute on function public.set_working_hours(uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. set_staff_services
--
-- Replaces the staff member's service set (duplicates ignored, max 200 ids,
-- empty array clears). Services must belong to the staff member's shop: the
-- composite FK (service_id, shop_id) rejects unknown or foreign ids.
-- Errors (P0001): not_found, invalid_input.
-- ---------------------------------------------------------------------------
create or replace function public.set_staff_services(p_staff_id uuid, p_service_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_shop_id uuid;
begin
  if p_staff_id is null
     or p_service_ids is null
     or coalesce(array_length(p_service_ids, 1), 0) > 200
     or array_position(p_service_ids, null) is not null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;

  select s.shop_id into v_shop_id
  from public.staff s
  where s.id = p_staff_id
  for update;

  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  delete from public.staff_services where staff_id = p_staff_id;

  begin
    insert into public.staff_services (shop_id, staff_id, service_id)
    select distinct v_shop_id, p_staff_id, sid
    from unnest(p_service_ids) sid;
  exception
    when foreign_key_violation or not_null_violation then
      raise exception 'invalid_input' using errcode = 'P0001';
  end;
end;
$$;

revoke all on function public.set_staff_services(uuid, uuid[]) from public, anon;
grant execute on function public.set_staff_services(uuid, uuid[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Booking status guard
--
-- Allowed: booked -> done | no_show | cancelled; done | no_show -> booked
-- (undo); any status -> itself. done <-> no_show must go through booked.
-- cancelled is final. Anything else: P0001 'invalid_transition'.
-- cancelled_at is owned by this trigger: set to now() (unless given) when a
-- booking becomes cancelled, frozen while cancelled, null otherwise.
-- Applies to every role, including service_role (cancel_booking_by_token does
-- booked -> cancelled, which is allowed). Inserts are not affected.
-- Undoing done/no_show -> booked re-enters bookings_no_overlap; if something
-- was booked over it meanwhile, the update fails with exclusion_violation
-- (23P01), which the server maps to 'slot_taken'.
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
      new.cancelled_at := coalesce(new.cancelled_at, now());
    end if;
  else
    new.cancelled_at := null;
  end if;

  return new;
end;
$$;

revoke all on function public.bookings_status_guard() from public, anon, authenticated;

create trigger bookings_status_guard
  before update of status, cancelled_at on public.bookings
  for each row execute function public.bookings_status_guard();

-- ---------------------------------------------------------------------------
-- 5. Storage bucket "media" (shop logos, staff photos).
--
-- Public bucket: files are readable by anyone via
-- /storage/v1/object/public/media/<path>. Writes happen only on the Next.js
-- server with the service role (which bypasses storage RLS), so there are
-- deliberately NO policies on storage.objects for anon or authenticated: they
-- can neither upload, overwrite, delete nor list. 300 KB, WebP only.
-- Created here (not in config.jsonc) so the same migration creates it in
-- production.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 307200, array['image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
