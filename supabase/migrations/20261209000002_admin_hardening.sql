-- Milestone 6 security review: DB hardening for the super admin.
--
--   1. Grants hygiene: authenticated loses TRUNCATE / TRIGGER / REFERENCES on
--      every public table (TRUNCATE bypasses RLS). Default privileges of role
--      postgres in schema public no longer hand anything to anon/authenticated
--      (tables, sequences) or EXECUTE to public/anon/authenticated (functions):
--      every new object must grant explicitly.
--   2. Platform admins and shop members are disjoint (triggers, P0001
--      platform_admin_not_allowed / shop_member_not_allowed), so an admin
--      session can't make an admin account a shop owner and then reset its
--      password through the owner flows.
--   3. public.admin_remove_owner(uuid, uuid): atomic "remove unless last owner".
--   4. public.admin_user_by_email(text): user lookup without a GoTrue token.
--   5. claim_due_reminders(): custom domain only if verified AND re-checked
--      within 3 days.
--   6. is_reserved_slug(): more reserved subdomains.

-- ---------------------------------------------------------------------------
-- 1. Grants hygiene
-- ---------------------------------------------------------------------------

-- Supabase's default privileges gave authenticated (and anon, revoked in
-- 20261205000002_rls.sql) ALL on new tables. The explicit revokes since then
-- only removed insert/update/delete, so TRUNCATE (not subject to RLS),
-- TRIGGER and REFERENCES survived. Owners keep exactly their select /
-- insert / update / delete table grants and the column grants on shops and
-- bookings (revoking a table-level privilege only touches column privileges of
-- the same type; there are no column-level REFERENCES grants).
revoke truncate, trigger, references on all tables in schema public from authenticated, anon;

-- Objects created by migrations are owned by postgres, so these are the
-- defaults that matter. Existing explicit grants are unchanged; new tables /
-- functions start with no access for API roles and must grant what they need.
-- (Defaults of supabase_admin can't be changed by postgres; no migration
-- creates objects as supabase_admin.)
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Platform admins are never shop members
-- ---------------------------------------------------------------------------

-- Both triggers take the same per-user advisory lock, so a concurrent
-- "insert membership" and "insert platform admin" for one user serialise and
-- the second one sees the first (read committed: the check runs after the lock
-- in a fresh snapshot).

create or replace function public.shop_members_not_platform_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('urigod:user-role:' || new.user_id::text, 0)
  );
  if exists (select 1 from public.platform_admins a where a.user_id = new.user_id) then
    raise exception 'platform_admin_not_allowed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.platform_admins_not_shop_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('urigod:user-role:' || new.user_id::text, 0)
  );
  if exists (select 1 from public.shop_members m where m.user_id = new.user_id) then
    raise exception 'shop_member_not_allowed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.shop_members_not_platform_admin() from public, anon, authenticated;
revoke all on function public.platform_admins_not_shop_member() from public, anon, authenticated;

drop trigger if exists shop_members_not_platform_admin on public.shop_members;
create trigger shop_members_not_platform_admin
  before insert or update on public.shop_members
  for each row execute function public.shop_members_not_platform_admin();

drop trigger if exists platform_admins_not_shop_member on public.platform_admins;
create trigger platform_admins_not_shop_member
  before insert or update on public.platform_admins
  for each row execute function public.platform_admins_not_shop_member();

-- ---------------------------------------------------------------------------
-- 3. Remove an owner unless it is the last one (service_role only)
-- ---------------------------------------------------------------------------

-- Returns 'ok' | 'not_found' (no such shop or no owner membership) |
-- 'last_owner'. The shop row lock serialises concurrent removals for one shop,
-- so two admins removing the two remaining owners can't leave zero.
create or replace function public.admin_remove_owner(p_shop_id uuid, p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_owners int;
begin
  perform 1 from public.shops s where s.id = p_shop_id for update;
  if not found then
    return 'not_found';
  end if;

  if not exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop_id and m.user_id = p_user_id and m.role = 'owner'
  ) then
    return 'not_found';
  end if;

  select count(*) into v_owners
  from public.shop_members m
  where m.shop_id = p_shop_id and m.role = 'owner';

  if v_owners <= 1 then
    return 'last_owner';
  end if;

  delete from public.shop_members m
  where m.shop_id = p_shop_id and m.user_id = p_user_id and m.role = 'owner';

  return 'ok';
end;
$$;

revoke all on function public.admin_remove_owner(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_remove_owner(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Look up an auth user by email (service_role only)
-- ---------------------------------------------------------------------------

-- Case-insensitive exact match on lower(btrim(p_email)). Zero rows when no
-- user matches (or p_email is null/blank). shop_ids = every shop_members row
-- of the user (any role; only 'owner' exists in v1), '{}' when none.
create or replace function public.admin_user_by_email(p_email text)
returns table (
  user_id           uuid,
  password_set      boolean,
  is_platform_admin boolean,
  shop_ids          uuid[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    coalesce(u.encrypted_password is not null and u.encrypted_password <> '', false),
    exists (select 1 from public.platform_admins a where a.user_id = u.id),
    coalesce(
      (select array_agg(m.shop_id order by m.created_at, m.shop_id)
       from public.shop_members m where m.user_id = u.id),
      '{}'::uuid[]
    )
  from auth.users u
  where pg_catalog.btrim(coalesce(p_email, '')) <> ''
    and pg_catalog.lower(u.email) = pg_catalog.lower(pg_catalog.btrim(p_email))
  order by u.created_at, u.id;
$$;

revoke all on function public.admin_user_by_email(text) from public, anon, authenticated;
grant execute on function public.admin_user_by_email(text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Reminder links: verified AND recently re-checked custom domain
-- ---------------------------------------------------------------------------

-- Same as 20261209000001_admin.sql except shop_custom_domain: also null unless
-- custom_domain_checked_at is within the last 3 days. The app re-checks
-- verified domains daily; one that stopped being re-checked (provider down,
-- domain removed there) falls back to the slug URL. Same signature and grants.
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
  select c.id, c.shop_id, s.name, s.slug,
         case when s.custom_domain_status = 'verified'
                   and s.custom_domain_checked_at > now() - interval '3 days'
              then s.custom_domain end,
         c.start_at, sv.name, st.name, c.customer_phone, c.cancel_token
  from claimed c
  join public.shops s on s.id = c.shop_id
  join public.services sv on sv.id = c.service_id
  join public.staff st on st.id = c.staff_id
  order by c.start_at, c.id;
$$;

revoke all on function public.claim_due_reminders(int) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(int) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Reserved slugs (TS mirror must match)
-- ---------------------------------------------------------------------------

-- Checked before writing: no shop uses any of the added slugs (only 'demo').
create or replace function public.is_reserved_slug(p_slug text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select p_slug = any (array[
    'app', 'admin', 'www', 'www1', 'api', 'mail', 'email', 'webmail', 'smtp', 'mx',
    'ns', 'ns1', 'ns2', 'ftp', 'm', 'static', 'assets', 'cdn', 'status', 'help',
    'support', 'docs', 'blog', 'dashboard', 'login', 'auth', 'billing', 'vercel',
    'root', 'test', 'dev', 'staging'
  ]);
$$;

revoke all on function public.is_reserved_slug(text) from public, anon;
grant execute on function public.is_reserved_slug(text) to authenticated, service_role;
