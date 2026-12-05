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

drop table demo_day;
