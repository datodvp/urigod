-- Milestone 6: super admin + custom domains.
--
--   * shops.custom_domain: hostname-shape CHECK (lowercase labels a-z0-9-, at
--     least one dot, letter-first TLD so IPs are impossible, <= 253 chars, no
--     leading "www."). The admin UI stores the apex; "www." redirects to it.
--   * shops.custom_domain_status / _checked_at / _message: domain state as last
--     reported by the hosting provider. Status is null iff custom_domain is null.
--     Owners cannot write them: the owner column grant on shops stays
--     (name, logo_url, address, phone, settings) from 20261205000002_rls.sql.
--   * public.is_reserved_slug(text): reserved shop slugs (subdomains used by
--     the platform). CHECK shops_slug_not_reserved. TS mirrors the list.
--   * public.admin_shop_overview() / public.admin_shop_owners(uuid): reporting
--     for the super admin. SECURITY DEFINER, service_role only. The admin server
--     checks public.platform_admins first and then uses the service role, so
--     there are no platform-admin RLS policies (decision D-30).
--   * claim_due_reminders(): shop_custom_domain only when the domain is verified.

-- ---------------------------------------------------------------------------
-- Reserved slugs
-- ---------------------------------------------------------------------------

create or replace function public.is_reserved_slug(p_slug text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select p_slug = any (array[
    'app', 'admin', 'www', 'api', 'mail', 'smtp', 'static', 'assets', 'cdn',
    'status', 'help', 'support', 'docs', 'blog', 'dashboard', 'login', 'auth',
    'root', 'test', 'dev', 'staging'
  ]);
$$;

comment on function public.is_reserved_slug(text) is
  'Shop slugs the platform keeps for itself. Mirrored in TS; keep both lists equal.';

-- Used by a CHECK on shops, so every role that inserts or updates shops needs
-- EXECUTE (owners update their shop row, the server creates shops). Not anon.
revoke all on function public.is_reserved_slug(text) from public, anon;
grant execute on function public.is_reserved_slug(text) to authenticated, service_role;

alter table public.shops
  add constraint shops_slug_not_reserved check (not public.is_reserved_slug(slug));

-- ---------------------------------------------------------------------------
-- Custom domain shape and provider state
-- ---------------------------------------------------------------------------

alter table public.shops
  add column custom_domain_status     text,
  add column custom_domain_checked_at timestamptz,
  add column custom_domain_message    text;

alter table public.shops
  add constraint shops_custom_domain_shape check (
    custom_domain is null or (
      char_length(custom_domain) <= 253
      and custom_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$'
      and custom_domain !~ '^www\.'
    )
  ),
  add constraint shops_custom_domain_status_valid check (
    custom_domain_status is null
    or custom_domain_status in ('pending', 'verified', 'misconfigured')
  ),
  add constraint shops_custom_domain_status_present check (
    (custom_domain is null) = (custom_domain_status is null)
  ),
  add constraint shops_custom_domain_message_len check (
    custom_domain_message is null or char_length(custom_domain_message) <= 300
  );

comment on column public.shops.custom_domain_status is
  'null iff custom_domain is null; pending | verified | misconfigured (hosting provider state). Admin only.';
comment on column public.shops.custom_domain_checked_at is
  'When the provider was last asked about custom_domain. Admin only.';
comment on column public.shops.custom_domain_message is
  'Provider hint shown to the admin (English, <= 300 chars). Admin only.';

-- Owners: unchanged column grant, restated so this migration is self-evident.
-- authenticated may update only these columns of its own shop (RLS shops_update).
revoke insert, update, delete on public.shops from authenticated;
grant update (name, logo_url, address, phone, settings) on public.shops to authenticated;

-- ---------------------------------------------------------------------------
-- Admin reporting (service_role only)
-- ---------------------------------------------------------------------------

-- One row per shop (shops without bookings get zeros). Cancelled bookings are
-- never counted.
--   total        : all non-cancelled bookings
--   last_30_days : non-cancelled, start_at in (now() - 30 days, now()]
--   upcoming     : status 'booked' and start_at > now()
create or replace function public.admin_shop_overview()
returns table (shop_id uuid, total bigint, last_30_days bigint, upcoming bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    count(b.id) filter (where b.status <> 'cancelled'),
    count(b.id) filter (where b.status <> 'cancelled'
                          and b.start_at >  now() - interval '30 days'
                          and b.start_at <= now()),
    count(b.id) filter (where b.status = 'booked' and b.start_at > now())
  from public.shops s
  left join public.bookings b on b.shop_id = s.id
  group by s.id;
$$;

-- Owners (shop_members.role = 'owner') with their auth account data. Null
-- p_shop_id = all shops. password_set is false for invited users who have not
-- set a password yet (GoTrue stores '' or null then).
create or replace function public.admin_shop_owners(p_shop_id uuid default null)
returns table (
  shop_id uuid,
  user_id uuid,
  email text,
  last_sign_in_at timestamptz,
  password_set boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.shop_id,
    u.id,
    u.email::text,
    u.last_sign_in_at,
    coalesce(u.encrypted_password is not null and u.encrypted_password <> '', false)
  from public.shop_members m
  join auth.users u on u.id = m.user_id
  where m.role = 'owner'
    and (p_shop_id is null or m.shop_id = p_shop_id)
  order by m.shop_id, m.created_at, u.email;
$$;

revoke all on function public.admin_shop_overview() from public, anon, authenticated;
revoke all on function public.admin_shop_owners(uuid) from public, anon, authenticated;
grant execute on function public.admin_shop_overview() to service_role;
grant execute on function public.admin_shop_owners(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Reminder links: only a verified custom domain
-- ---------------------------------------------------------------------------

-- Same as 20261208000001_reminders.sql except shop_custom_domain: it is now
-- null unless custom_domain_status = 'verified', so the reminder's cancel link
-- falls back to the slug URL while a domain is pending or misconfigured (a
-- cancel link to a host that doesn't serve the shop yet would be dead). Same
-- signature and grants.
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
         case when s.custom_domain_status = 'verified' then s.custom_domain end,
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
-- Housekeeping: anon must not execute any public function
-- ---------------------------------------------------------------------------

-- shop_settings_valid() (20261205000001) kept the default EXECUTE for PUBLIC,
-- so anon could call it via RPC (harmless pure function, but against the
-- "anon has no grants" rule). It backs the shops.settings CHECK, so the roles
-- that write shops keep EXECUTE.
revoke all on function public.shop_settings_valid(jsonb) from public, anon;
grant execute on function public.shop_settings_valid(jsonb) to authenticated, service_role;
