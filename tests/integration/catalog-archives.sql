-- Run only against the development database. All fixtures roll back.
begin;
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
 ('12000000-0000-4000-8000-000000000001','archive-admin@example.invalid','{}',false),
 ('12000000-0000-4000-8000-000000000002','archive-customer@example.invalid','{}',false);
update public.profiles set role='super_admin' where id='12000000-0000-4000-8000-000000000001';
insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published,archived)
 values ('22000000-0000-4000-8000-000000000001','Archived package',1000,1,10,false,true);
insert into public.resources(id,label,capacity,active,archived)
 values ('32000000-0000-4000-8000-000000000001','Archived room',10,false,true);
insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,published,archived)
 values ('42000000-0000-4000-8000-000000000001','22000000-0000-4000-8000-000000000001','32000000-0000-4000-8000-000000000001','Old event','Old venue','2020-01-01T01:00:00Z','2020-01-01T03:00:00Z',10,false,true);
select set_config('request.jwt.claims','{"sub":"12000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ declare x jsonb; failed boolean:=false; begin
 update public.packages set description='Corrected archived package' where id='22000000-0000-4000-8000-000000000001';
 if not found then raise exception 'admin cannot edit archived package'; end if;
 update public.resources set location='Corrected archived room' where id='32000000-0000-4000-8000-000000000001';
 if not found then raise exception 'admin cannot edit archived resource'; end if;
 x:=public.app_command('upsert_event','{"id":"42000000-0000-4000-8000-000000000001","title":"Corrected title","venue":"Corrected venue","capacity":12}');
 if x->>'title'<>'Corrected title' or x->>'venue'<>'Corrected venue' or (x->>'capacity')::int<>12 then raise exception 'archived metadata not saved'; end if;
 if not (x->>'archived')::boolean or (x->>'published')::boolean then raise exception 'archive state changed'; end if;
 if (x->>'starts_at')::timestamptz<>'2020-01-01T01:00:00Z'::timestamptz or x->>'package_id'<>'22000000-0000-4000-8000-000000000001' or x->>'resource_id'<>'32000000-0000-4000-8000-000000000001' then raise exception 'historical associations changed'; end if;
 if exists(select 1 from public.occupancy where event_id='42000000-0000-4000-8000-000000000001') then raise exception 'archived occupancy created'; end if;
 begin perform public.app_command('upsert_event','{"id":"42000000-0000-4000-8000-000000000001","published":true}'); exception when others then failed:=true; end;
 if not failed then raise exception 'archived event was republished'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"12000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare failed boolean:=false; begin
 if exists(select 1 from public.packages where id='22000000-0000-4000-8000-000000000001')
  or exists(select 1 from public.resources where id='32000000-0000-4000-8000-000000000001')
  or exists(select 1 from public.events where id='42000000-0000-4000-8000-000000000001') then raise exception 'customer can read archived catalog'; end if;
 begin perform public.app_command('upsert_event','{"id":"42000000-0000-4000-8000-000000000001","title":"Unauthorized edit"}'); exception when others then failed:=true; end;
 if not failed then raise exception 'customer edited archived event'; end if;
end $$;
rollback;
