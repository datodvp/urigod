-- Row Level Security.
--
-- Access model:
--   * anon (public booking pages): NO direct table access. The Next.js server
--     reads/writes booking data with the service role, always scoped to the
--     shop resolved from the request host.
--   * authenticated (shop owners in app.urigod.ge): only rows of shops they are
--     a member of.
--   * service_role: bypasses RLS (server only, never shipped to the browser).
-- Server code still checks permissions itself; RLS is the safety net.

-- Defence in depth: strip the default grants Supabase gives anon.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on functions from anon;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True when the current user may manage the shop. SECURITY DEFINER so the
-- lookup itself is not subject to shop_members RLS (avoids recursion).
create or replace function public.has_shop_access(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins a where a.user_id = (select auth.uid())
  );
$$;

revoke all on function public.has_shop_access(uuid) from public;
revoke all on function public.is_platform_admin() from public;
grant execute on function public.has_shop_access(uuid) to authenticated, service_role;
grant execute on function public.is_platform_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------

alter table public.shops             enable row level security;
alter table public.shop_members      enable row level security;
alter table public.platform_admins   enable row level security;
alter table public.staff             enable row level security;
alter table public.services          enable row level security;
alter table public.staff_services    enable row level security;
alter table public.working_hours     enable row level security;
alter table public.time_off          enable row level security;
alter table public.customers         enable row level security;
alter table public.bookings          enable row level security;
alter table public.otp_codes         enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.rate_limits       enable row level security;

-- otp_codes, customer_sessions, rate_limits, platform_admins: no policies →
-- service_role only.
revoke all on public.otp_codes, public.customer_sessions, public.rate_limits,
  public.platform_admins from authenticated;

-- ---------------------------------------------------------------------------
-- shops: owners read their shop and may edit only profile + settings columns.
-- slug, custom_domain and status are managed by the super admin (service role).
-- ---------------------------------------------------------------------------

create policy shops_select on public.shops
  for select to authenticated
  using (public.has_shop_access(id));

create policy shops_update on public.shops
  for update to authenticated
  using (public.has_shop_access(id))
  with check (public.has_shop_access(id));

revoke insert, update, delete on public.shops from authenticated;
grant update (name, logo_url, address, phone, settings) on public.shops to authenticated;

-- ---------------------------------------------------------------------------
-- shop_members: a user sees their own memberships. Changes via service role.
-- ---------------------------------------------------------------------------

create policy shop_members_select on public.shop_members
  for select to authenticated
  using (user_id = (select auth.uid()));

revoke insert, update, delete on public.shop_members from authenticated;

-- ---------------------------------------------------------------------------
-- Shop-owned configuration tables: full CRUD for the shop's owners.
-- ---------------------------------------------------------------------------

create policy staff_all on public.staff
  for all to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

create policy services_all on public.services
  for all to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

create policy staff_services_all on public.staff_services
  for all to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

create policy working_hours_all on public.working_hours
  for all to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

create policy time_off_all on public.time_off
  for all to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

-- ---------------------------------------------------------------------------
-- bookings: owners read and update (status changes). New bookings go through
-- public.create_booking() so the overlap re-check runs under a lock. No delete:
-- bookings are cancelled, never removed.
-- ---------------------------------------------------------------------------

create policy bookings_select on public.bookings
  for select to authenticated
  using (public.has_shop_access(shop_id));

create policy bookings_update on public.bookings
  for update to authenticated
  using (public.has_shop_access(shop_id))
  with check (public.has_shop_access(shop_id));

revoke insert, update, delete on public.bookings from authenticated;
grant update (status, cancelled_at, customer_name, customer_phone) on public.bookings to authenticated;

-- ---------------------------------------------------------------------------
-- customers: owners see a customer only if that customer booked at their shop.
-- ---------------------------------------------------------------------------

create policy customers_select on public.customers
  for select to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.customer_id = customers.id
        and public.has_shop_access(b.shop_id)
    )
  );

revoke insert, update, delete on public.customers from authenticated;
