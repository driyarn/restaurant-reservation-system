-- Development database only. All fixtures and mutations roll back.
begin;
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
 ('13000000-0000-4000-8000-000000000001','unarchive-admin@example.invalid','{}',false),
 ('13000000-0000-4000-8000-000000000002','unarchive-staff@example.invalid','{}',false),
 ('13000000-0000-4000-8000-000000000003','unarchive-customer@example.invalid','{}',false);
update public.profiles set role='super_admin' where id='13000000-0000-4000-8000-000000000001';
update public.profiles set role='staff' where id='13000000-0000-4000-8000-000000000002';
insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published,archived)
 values ('23000000-0000-4000-8000-000000000001','Unarchive package',1000,1,10,false,true);
insert into public.resources(id,label,capacity,active,archived)
 values ('33000000-0000-4000-8000-000000000001','Unarchive room',10,false,true);
insert into public.events(id,package_id,resource_id,title,starts_at,ends_at,capacity,published,archived)
 values ('43000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000001','33000000-0000-4000-8000-000000000001','Unarchive past event','2020-01-01T01:07:23Z','2020-01-01T03:07:23Z',10,false,true);
select set_config('request.jwt.claims','{"sub":"13000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$ declare x jsonb; begin
 x:=public.app_command('unarchive_record','{"table":"packages","id":"23000000-0000-4000-8000-000000000001","reason":"Review for reuse"}');
 if (x->>'archived')::boolean or (x->>'published')::boolean then raise exception 'package not restored as draft'; end if;
 x:=public.app_command('unarchive_record','{"table":"resources","id":"33000000-0000-4000-8000-000000000001","reason":"Review for reuse"}');
 if (x->>'archived')::boolean or (x->>'active')::boolean then raise exception 'resource not restored inactive'; end if;
 x:=public.app_command('unarchive_record','{"table":"events","id":"43000000-0000-4000-8000-000000000001","reason":"Review for reuse"}');
 if (x->>'archived')::boolean or (x->>'published')::boolean then raise exception 'event not restored as draft'; end if;
 if (x->>'starts_at')::timestamptz<>'2020-01-01T01:07:23Z'::timestamptz or x->>'resource_id'<>'33000000-0000-4000-8000-000000000001' then raise exception 'historical event changed'; end if;
 if exists(select 1 from public.occupancy where event_id='43000000-0000-4000-8000-000000000001') then raise exception 'unarchive created occupancy'; end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from public.audit_log where actor_id='13000000-0000-4000-8000-000000000001' and action='unarchive_record' and details->>'reason'='Review for reuse')<>3 then raise exception 'unarchive audit missing'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"13000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare failed boolean:=false; begin
 begin perform public.app_command('unarchive_record','{"table":"packages","id":"23000000-0000-4000-8000-000000000001","reason":"Unauthorized restore"}'); exception when others then
  if sqlerrm not like 'FORBIDDEN:%' then raise; end if; failed:=true;
 end;
 if not failed then raise exception 'staff unarchived record'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"13000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare failed boolean:=false; begin
 if exists(select 1 from public.packages where id='23000000-0000-4000-8000-000000000001')
  or exists(select 1 from public.resources where id='33000000-0000-4000-8000-000000000001')
  or exists(select 1 from public.events where id='43000000-0000-4000-8000-000000000001') then raise exception 'restored draft visible to customer'; end if;
 begin perform public.app_command('unarchive_record','{"table":"packages","id":"23000000-0000-4000-8000-000000000001","reason":"Unauthorized restore"}'); exception when others then
  if sqlerrm not like 'FORBIDDEN:%' then raise; end if; failed:=true;
 end;
 if not failed then raise exception 'customer unarchived record'; end if;
end $$;
rollback;
