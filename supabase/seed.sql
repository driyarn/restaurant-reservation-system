-- DEVELOPMENT CATALOG ONLY. No users, receipts, reviews or financial balances.
insert into public.packages(id,title,description,inclusions,image_url,unit_price_centavos,min_guests,max_guests,duration_minutes,published,pricing_model,full_price_centavos,included_guests) values
 ('70000000-0000-4000-8000-000000000001','Chef''s Table','Development offering: a hosted dining experience for your group.',array['Hosted dining experience','Reserved seating','Event coordination'],'/assets/cd6c7.png',150000,2,12,120,true,'flat',2000000,12),
 ('70000000-0000-4000-8000-000000000002','Season Tasting','Development offering: a guided seasonal celebration.',array['Seasonal experience','Reserved seating','Host service'],'/assets/67e6e.png',200000,1,30,120,true,'flat',1000000,30),
 ('70000000-0000-4000-8000-000000000003','Private Celebration','Development offering: an exclusive gathering for a special occasion.',array['Exclusive space reservation','Event coordination','Celebration setup'],'/assets/28b34.png',250000,4,40,180,true,'flat',3000000,40)
on conflict(id) do nothing;
insert into public.resources(id,label,kind,location,capacity) values
 ('71000000-0000-4000-8000-000000000001','Table 01','table','Main dining room',4),
 ('71000000-0000-4000-8000-000000000002','Table 02','table','Main dining room',6),
 ('71000000-0000-4000-8000-000000000003','Celebration Room','private_room','Private dining',40)
on conflict(id) do nothing;
-- Seed events intentionally use no exclusive resource; operational event publishing
-- should use upsert_event so resource occupancy is maintained atomically.
insert into public.events(id,package_id,title,venue,starts_at,ends_at,capacity,published) values
 ('72000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000002','Season Tasting','Krusty Krab Dining Hall',((now() at time zone 'Asia/Manila')::date+14+time '18:00') at time zone 'Asia/Manila',((now() at time zone 'Asia/Manila')::date+14+time '20:00') at time zone 'Asia/Manila',30,true),
 ('72000000-0000-4000-8000-000000000002','70000000-0000-4000-8000-000000000001','Chef''s Table','Krusty Krab Dining Hall',((now() at time zone 'Asia/Manila')::date+21+time '18:00') at time zone 'Asia/Manila',((now() at time zone 'Asia/Manila')::date+21+time '20:00') at time zone 'Asia/Manila',12,true)
on conflict(id) do nothing;
