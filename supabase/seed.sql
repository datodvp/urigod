-- Local development seed: one fictional demo shop.
-- Runs automatically on `npm run db:reset`. Bookings are placed relative to
-- "today" in Asia/Tbilisi so the demo always has fresh data.

insert into public.shops (id, name, slug, address, phone)
values (
  '00000000-0000-4000-8000-000000000001',
  'Demo Barbershop',
  'demo',
  'ილია ჭავჭავაძის გამზ. 1, თბილისი',
  '+995555000000'
);

insert into public.staff (id, shop_id, name, sort_order) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'გიორგი', 1),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001', 'ლუკა',   2),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000001', 'ნიკა',   3);

insert into public.services (id, shop_id, name, price_gel, duration_min, sort_order) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-000000000001', 'თმის შეჭრა',          30, 30, 1),
  ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-000000000001', 'წვერის კორექცია',     20, 20, 2),
  ('00000000-0000-4000-8000-0000000000b3', '00000000-0000-4000-8000-000000000001', 'თმა + წვერი',         45, 50, 3),
  ('00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-000000000001', 'ბავშვის თმის შეჭრა', 25, 30, 4);

-- გიორგი: everything. ლუკა: no beard-only. ნიკა: no kids.
insert into public.staff_services (shop_id, staff_id, service_id)
select '00000000-0000-4000-8000-000000000001', st, sv
from (values
  ('00000000-0000-4000-8000-0000000000a1'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b2'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b3'),
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b4'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b3'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b4'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b1'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b2'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3')
) as t(st, sv);

-- Weekday: 0 = Sunday ... 6 = Saturday.
-- გიორგი: Mon-Sat, split shift 10-14 and 15-20.
insert into public.working_hours (shop_id, staff_id, weekday, start_time, end_time)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a1', d, r.s, r.e
from generate_series(1, 6) d,
     (values (time '10:00', time '14:00'), (time '15:00', time '20:00')) as r(s, e);

-- ლუკა: Tue-Sun, 11-21.
insert into public.working_hours (shop_id, staff_id, weekday, start_time, end_time)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a2', d, '11:00', '21:00'
from unnest(array[0, 2, 3, 4, 5, 6]) d;

-- ნიკა: Mon-Fri, 10-19.
insert into public.working_hours (shop_id, staff_id, weekday, start_time, end_time)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a3', d, '10:00', '19:00'
from generate_series(1, 5) d;

-- "Demo day" = the first day from tomorrow that is Tue-Fri (everyone works).
create temporary table demo_day as
select d::date as day
from generate_series((now() at time zone 'Asia/Tbilisi')::date + 1,
                     (now() at time zone 'Asia/Tbilisi')::date + 7, interval '1 day') d
where extract(dow from d) between 2 and 5
order by d
limit 1;

-- ნიკა is off the whole day after the demo day.
insert into public.time_off (shop_id, staff_id, start_at, end_at, reason)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000a3',
       (day + 1)::timestamp at time zone 'Asia/Tbilisi',
       (day + 2)::timestamp at time zone 'Asia/Tbilisi',
       'Day off'
from demo_day;

insert into public.customers (id, phone, name) values
  ('00000000-0000-4000-8000-0000000000c1', '+995555111111', 'დავით'),
  ('00000000-0000-4000-8000-0000000000c2', '+995555222222', 'ნინო');

-- A few bookings on the demo day, inserted directly by the seed.
insert into public.bookings (
  shop_id, staff_id, service_id, customer_id, customer_name, customer_phone,
  price_gel, duration_min, start_at, end_at, source
)
select '00000000-0000-4000-8000-000000000001', b.staff_id, b.service_id, b.customer_id,
       b.customer_name, b.customer_phone, s.price_gel, s.duration_min,
       (dd.day + b.local_time) at time zone 'Asia/Tbilisi',
       (dd.day + b.local_time + make_interval(mins => s.duration_min)) at time zone 'Asia/Tbilisi',
       b.source
from demo_day dd, (values
  ('00000000-0000-4000-8000-0000000000a1'::uuid, '00000000-0000-4000-8000-0000000000b1'::uuid,
   '00000000-0000-4000-8000-0000000000c1'::uuid, 'დავით', '+995555111111', time '11:00', 'online'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b3',
   '00000000-0000-4000-8000-0000000000c2', 'ნინო', '+995555222222', time '12:00', 'online'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b1',
   null, 'Walk-in', null, time '15:30', 'manual')
) as b(staff_id, service_id, customer_id, customer_name, customer_phone, local_time, source)
join public.services s on s.id = b.service_id;

-- "Past day" = the most recent Tue-Fri before today (everyone works), for
-- finished bookings (done / no_show).
create temporary table past_day as
select d::date as day
from generate_series((now() at time zone 'Asia/Tbilisi')::date - 7,
                     (now() at time zone 'Asia/Tbilisi')::date - 1, interval '1 day') d
where extract(dow from d) between 2 and 5
order by d desc
limit 1;

-- More calendar data. day_offset is relative to the base day; staff work on
-- every row's day: demo day is Tue-Fri, +1 is Wed-Sat (Nika is off, see
-- time_off), +2 is Thu-Sun (only Luka works every one of those).
-- Each row: base ('demo' | 'past'), day offset, staff, service, customer,
-- name, phone, local time, source, status. Upcoming online bookings per
-- customer stay within the cap of 3 (…c1: 1, …c2: 3).
insert into public.bookings (
  shop_id, staff_id, service_id, customer_id, customer_name, customer_phone,
  price_gel, duration_min, start_at, end_at, source, status, cancelled_at
)
select '00000000-0000-4000-8000-000000000001', b.staff_id, b.service_id, b.customer_id,
       b.customer_name, b.customer_phone, s.price_gel, s.duration_min,
       (d.day + b.day_offset + b.local_time) at time zone 'Asia/Tbilisi',
       (d.day + b.day_offset + b.local_time + make_interval(mins => s.duration_min))
         at time zone 'Asia/Tbilisi',
       b.source, b.status,
       case when b.status = 'cancelled' then now() end
from (values
  -- demo day
  ('demo', 0, '00000000-0000-4000-8000-0000000000a1'::uuid, '00000000-0000-4000-8000-0000000000b3'::uuid,
   null::uuid, 'ლევანი', '+995555333333', time '16:00', 'manual', 'booked'),
  ('demo', 0, '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1',
   '00000000-0000-4000-8000-0000000000c1', 'დავით', '+995555111111', time '14:00', 'online', 'cancelled'),
  ('demo', 0, '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b2',
   '00000000-0000-4000-8000-0000000000c2', 'ნინო', '+995555222222', time '10:30', 'online', 'booked'),
  -- demo day + 1
  ('demo', 1, '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b4',
   '00000000-0000-4000-8000-0000000000c2', 'ნინო', '+995555222222', time '10:00', 'online', 'booked'),
  ('demo', 1, '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1',
   null, 'Walk-in', null, time '17:00', 'manual', 'booked'),
  -- demo day + 2
  -- (manual: customer …c1 must keep <= 1 upcoming online booking, because
  -- scripts/race-test.ts books for …c1 and the cap is 3)
  ('demo', 2, '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b3',
   null, 'ანა', '+995555444444', time '13:00', 'manual', 'booked'),
  -- past day: finished bookings
  ('past', 0, '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1',
   '00000000-0000-4000-8000-0000000000c1', 'დავით', '+995555111111', time '11:00', 'online', 'done'),
  ('past', 0, '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000b3',
   '00000000-0000-4000-8000-0000000000c2', 'ნინო', '+995555222222', time '12:00', 'online', 'no_show'),
  ('past', 0, '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000b1',
   null, 'Walk-in', null, time '15:00', 'manual', 'done')
) as b(base, day_offset, staff_id, service_id, customer_id, customer_name, customer_phone,
       local_time, source, status)
join (select 'demo' as base, day from demo_day
      union all
      select 'past', day from past_day) d on d.base = b.base
join public.services s on s.id = b.service_id;

drop table demo_day;
drop table past_day;

-- ---------------------------------------------------------------------------
-- Demo shop owner login (LOCAL ONLY, test credentials):
--   email owner@demo.test, password demo-owner-pass
-- Inserted straight into auth.users / auth.identities (signup is disabled).
-- The token columns must be '' rather than null, or GoTrue fails to load the
-- user on sign-in.
-- ---------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
) values (
  '00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000d1',
  'authenticated', 'authenticated', 'owner@demo.test',
  extensions.crypt('demo-owner-pass', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', '', '', '', '', ''
);

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
) values (
  '00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d1',
  '00000000-0000-4000-8000-0000000000d1', 'email',
  '{"sub": "00000000-0000-4000-8000-0000000000d1", "email": "owner@demo.test", "email_verified": true}',
  now(), now(), now()
);

insert into public.shop_members (user_id, shop_id, role)
values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-000000000001', 'owner');

-- ---------------------------------------------------------------------------
-- Platform super admin login (LOCAL ONLY, test credentials):
--   email admin@urigod.test, password demo-admin-pass
-- Same shape as the owner above; listed in platform_admins, owns no shop.
-- Sign in at http://admin.localhost:3000/login.
-- ---------------------------------------------------------------------------
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
) values (
  '00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000e1',
  'authenticated', 'authenticated', 'admin@urigod.test',
  extensions.crypt('demo-admin-pass', extensions.gen_salt('bf')), now(),
  '{"provider": "email", "providers": ["email"]}', '{}', now(), now(),
  '', '', '', '', '', '', '', ''
);

insert into auth.identities (
  id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
) values (
  '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e1',
  '00000000-0000-4000-8000-0000000000e1', 'email',
  '{"sub": "00000000-0000-4000-8000-0000000000e1", "email": "admin@urigod.test", "email_verified": true}',
  now(), now(), now()
);

insert into public.platform_admins (user_id)
values ('00000000-0000-4000-8000-0000000000e1');

-- ---------------------------------------------------------------------------
-- Reminder job Vault secrets (LOCAL ONLY, test values).
-- pg_cron's 'urigod-reminders' job calls public.trigger_reminder_job(), which
-- POSTs to this URL with "Authorization: Bearer <secret>". The secret must equal
-- CRON_SECRET in .env.local. host.docker.internal reaches the Next dev server on
-- the host from inside the database container. Upsert by name, so re-running the
-- seed doesn't fail on the unique secret name.
-- ---------------------------------------------------------------------------
do $$
declare
  v_secret record;
  v_id uuid;
begin
  for v_secret in
    select * from (values
      ('reminder_job_url', 'http://host.docker.internal:3000/api/cron/reminders',
       'URL pg_cron POSTs to for reminder SMS'),
      ('reminder_job_secret', 'local-dev-reminder-secret-0123456789abcdef',
       'Bearer token for the reminder cron route (= CRON_SECRET)')
    ) as t(name, value, description)
  loop
    select s.id into v_id from vault.secrets s where s.name = v_secret.name;
    if v_id is null then
      perform vault.create_secret(v_secret.value, v_secret.name, v_secret.description);
    else
      perform vault.update_secret(v_id, v_secret.value, v_secret.name, v_secret.description);
    end if;
  end loop;
end;
$$;
