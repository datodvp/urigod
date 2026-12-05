-- Milestone 3: OTP verification and customer self-cancellation by token.
-- Both functions are server-only (service_role). Return values / error codes are
-- a contract with the TypeScript callers; do not rename them.

-- ---------------------------------------------------------------------------
-- otp_verify: checks a code hash against the newest unconsumed code for a phone.
-- Returns one of: 'ok', 'invalid', 'expired', 'too_many_attempts', 'not_found'.
-- Every verification attempt (right or wrong) counts towards the limit of 5.
-- ---------------------------------------------------------------------------
create or replace function public.otp_verify(p_phone text, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.otp_codes;
begin
  select * into v_row
  from public.otp_codes
  where phone = p_phone and consumed_at is null
  order by created_at desc
  limit 1
  for update;

  if not found then
    return 'not_found';
  end if;

  if v_row.expires_at <= now() then
    return 'expired';
  end if;

  if v_row.attempts >= 5 then
    return 'too_many_attempts';
  end if;

  update public.otp_codes
  set attempts = attempts + 1
  where id = v_row.id;

  if v_row.code_hash = p_code_hash then
    update public.otp_codes
    set consumed_at = now()
    where phone = p_phone and consumed_at is null;
    return 'ok';
  end if;

  return 'invalid';
end;
$$;

revoke all on function public.otp_verify(text, text) from public, anon, authenticated;
grant execute on function public.otp_verify(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- cancel_booking_by_token: customer cancels via the link in their SMS.
-- Raises P0001 with: not_found, already_cancelled, too_late.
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
