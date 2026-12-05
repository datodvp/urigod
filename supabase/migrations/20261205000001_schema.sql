-- Urigod core schema.
-- All timestamps are timestamptz (stored UTC). Local business time is Asia/Tbilisi.
-- weekday convention: 0 = Sunday … 6 = Saturday (same as JS Date#getDay and Postgres dow).

create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Shops
-- ---------------------------------------------------------------------------

create or replace function public.shop_settings_valid(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(s) = 'object'
    and (s->>'slot_step')::int in (15, 30)
    and (s->>'min_notice_min')::int between 0 and 10080
    and (s->>'max_days_ahead')::int between 1 and 90
    and (s->>'buffer_min')::int between 0 and 120
    and (s->>'cancel_cutoff_min')::int between 0 and 10080
    and (s->>'reminder_before_min')::int between 0 and 2880
    and (s->>'default_locale') in ('ka', 'en');
$$;

create table public.shops (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(name) between 1 and 100),
  slug          text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  logo_url      text,
  address       text,
  phone         text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  custom_domain text unique check (custom_domain is null or custom_domain = lower(custom_domain)),
  status        text not null default 'active' check (status in ('active', 'inactive')),
  settings      jsonb not null default '{
                  "slot_step": 15,
                  "min_notice_min": 60,
                  "max_days_ahead": 14,
                  "buffer_min": 0,
                  "cancel_cutoff_min": 120,
                  "reminder_before_min": 120,
                  "default_locale": "ka"
                }'::jsonb check (public.shop_settings_valid(settings)),
  created_at    timestamptz not null default now()
);

-- Users who may manage a shop. Only 'owner' is used in v1; 'staff' is reserved.
create table public.shop_members (
  user_id    uuid not null references auth.users (id) on delete cascade,
  shop_id    uuid not null references public.shops (id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (user_id, shop_id)
);
create index shop_members_shop_idx on public.shop_members (shop_id);

-- Platform super admins (admin.urigod.ge).
create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Staff & services
-- ---------------------------------------------------------------------------

create table public.staff (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null references public.shops (id) on delete cascade,
  name       text not null check (length(name) between 1 and 100),
  photo_url  text,
  sort_order int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, shop_id) -- target for composite FKs that pin rows to one shop
);
create index staff_shop_idx on public.staff (shop_id);

create table public.services (
  id           uuid primary key default gen_random_uuid(),
  shop_id      uuid not null references public.shops (id) on delete cascade,
  name         text not null check (length(name) between 1 and 100),
  price_gel    numeric(10, 2) not null check (price_gel >= 0),
  duration_min int not null check (duration_min between 5 and 600),
  sort_order   int not null default 0,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (id, shop_id)
);
create index services_shop_idx on public.services (shop_id);

create table public.staff_services (
  shop_id    uuid not null,
  staff_id   uuid not null,
  service_id uuid not null,
  primary key (staff_id, service_id),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade,
  foreign key (service_id, shop_id) references public.services (id, shop_id) on delete cascade
);
create index staff_services_shop_idx on public.staff_services (shop_id);

create table public.working_hours (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null,
  staff_id   uuid not null,
  weekday    smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade
);
create index working_hours_staff_idx on public.working_hours (staff_id, weekday);
create index working_hours_shop_idx on public.working_hours (shop_id);

create table public.time_off (
  id         uuid primary key default gen_random_uuid(),
  shop_id    uuid not null,
  staff_id   uuid not null,
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  reason     text,
  created_at timestamptz not null default now(),
  check (end_at > start_at),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id) on delete cascade
);
create index time_off_staff_idx on public.time_off (staff_id, start_at);
create index time_off_shop_idx on public.time_off (shop_id);

-- ---------------------------------------------------------------------------
-- Customers & bookings
-- ---------------------------------------------------------------------------

-- Global (one row per phone across all shops); shops only see customers through
-- their own bookings.
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  phone      text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name       text check (name is null or length(name) between 1 and 100),
  created_at timestamptz not null default now()
);

create table public.bookings (
  id               uuid primary key default gen_random_uuid(),
  shop_id          uuid not null,
  staff_id         uuid not null,
  service_id       uuid not null,
  customer_id      uuid references public.customers (id) on delete set null,
  -- snapshots, so later edits to services/customers don't rewrite history
  customer_name    text check (customer_name is null or length(customer_name) between 1 and 100),
  customer_phone   text check (customer_phone is null or customer_phone ~ '^\+[1-9][0-9]{7,14}$'),
  price_gel        numeric(10, 2) not null check (price_gel >= 0),
  duration_min     int not null check (duration_min > 0),
  start_at         timestamptz not null,
  end_at           timestamptz not null,
  status           text not null default 'booked'
                     check (status in ('booked', 'done', 'cancelled', 'no_show')),
  source           text not null check (source in ('online', 'manual')),
  cancel_token     text not null unique
                     default encode(extensions.gen_random_bytes(24), 'hex'),
  reminder_sent_at timestamptz,
  cancelled_at     timestamptz,
  created_at       timestamptz not null default now(),
  check (end_at > start_at),
  foreign key (staff_id, shop_id) references public.staff (id, shop_id),
  foreign key (service_id, shop_id) references public.services (id, shop_id),
  -- Last line of defence against double booking: no two non-cancelled bookings
  -- of the same staff member may overlap. Half-open ranges, so 10:00-10:30 and
  -- 10:30-11:00 are allowed back to back.
  constraint bookings_no_overlap exclude using gist (
    staff_id with =,
    tstzrange(start_at, end_at, '[)') with &&
  ) where (status <> 'cancelled')
);
create index bookings_shop_start_idx on public.bookings (shop_id, start_at);
create index bookings_staff_start_idx on public.bookings (staff_id, start_at);
create index bookings_customer_idx on public.bookings (customer_id);
create index bookings_reminder_due_idx on public.bookings (start_at)
  where status = 'booked' and reminder_sent_at is null;

-- ---------------------------------------------------------------------------
-- OTP, customer device sessions, rate limiting (server-only tables)
-- ---------------------------------------------------------------------------

create table public.otp_codes (
  id          uuid primary key default gen_random_uuid(),
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash   text not null,
  expires_at  timestamptz not null,
  attempts    int not null default 0,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);
create index otp_codes_phone_idx on public.otp_codes (phone, created_at desc);

-- "Remember this device" for 180 days after a successful OTP. Only the hash of
-- the cookie token is stored.
create table public.customer_sessions (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers (id) on delete cascade,
  token_hash   text not null unique,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index customer_sessions_customer_idx on public.customer_sessions (customer_id);

-- Fixed-window counters, e.g. key 'otp:send:phone:+9955…'.
create table public.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  count        int not null default 0,
  primary key (key, window_start)
);
