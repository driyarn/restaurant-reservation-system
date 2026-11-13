begin;
insert into auth.users(id,email) values ('85000000-0000-4000-8000-000000000001','promo-editor@example.test');
update public.profiles set role='super_admin' where id='85000000-0000-4000-8000-000000000001';
insert into auth.users(id,email) values ('85000000-0000-4000-8000-000000000003','promo-customer@example.test');
insert into public.resources(id,label,capacity) values ('85000000-0000-4000-8000-000000000004','Promo room',10);
insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published) values ('85000000-0000-4000-8000-000000000002','Promo target',1000,1,10,true);
insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,published) values ('85000000-0000-4000-8000-000000000005','85000000-0000-4000-8000-000000000002','85000000-0000-4000-8000-000000000004','Boosted event','Dining room',now()+interval '20 days',now()+interval '20 days 2 hours',10,true);
select set_config('request.jwt.claims','{"sub":"85000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role service_role;
do $$
declare actor uuid:='85000000-0000-4000-8000-000000000001'; item jsonb; id uuid; n integer; before_quote jsonb;
begin
 item:=public.change_promotional_content(actor,null,'announcement','save','{"title":"Public","message":"Message","audience":"public","status":"published","placement":"announcement","starts_at":null,"ends_at":null,"target_id":null}');
 id:=(item->>'id')::uuid;
 select count(*) into n from public.read_promotional_content(false,now());
 if n<>1 then raise exception 'Public announcement missing'; end if;
 perform public.change_promotional_content(actor,id,'announcement','save',item||'{"audience":"customer"}');
 if exists(select from public.read_promotional_content(false,now())) then raise exception 'Customer copy leaked'; end if;
 if not exists(select from public.read_promotional_content(true,now())) then raise exception 'Customer copy missing'; end if;
 perform public.change_promotional_content(actor,id,'announcement','save',item||'{"starts_at":"2026-11-11T00:00:00+08:00","ends_at":"2026-11-12T00:00:00+08:00"}');
 if exists(select from public.read_promotional_content(false,'2026-11-10T15:59:59Z')) then raise exception 'Future item leaked'; end if;
 if not exists(select from public.read_promotional_content(false,'2026-11-10T16:00:00Z')) then raise exception 'Start must be inclusive'; end if;
 if exists(select from public.read_promotional_content(false,'2026-11-11T16:00:00Z')) then raise exception 'End must be exclusive'; end if;
 perform public.change_promotional_content(actor,id,'announcement','archive','{}');
 if exists(select from public.read_promotional_content(true,'2026-11-11T00:00:00Z')) then raise exception 'Archive leaked'; end if;
 item:=public.change_promotional_content(actor,null,'boost','save','{"title":"Featured","message":"Promotional copy","audience":"public","status":"published","placement":"package","target_id":"85000000-0000-4000-8000-000000000002"}');
 if not exists(select from public.read_promotional_content(false,now())) then raise exception 'Boost missing'; end if;

 perform public.change_promotional_content(actor,(item->>'id')::uuid,'boost','save',item||'{"status":"draft"}');
 if exists(select from public.read_promotional_content(false,now())) then raise exception 'Draft leaked'; end if;
 perform public.change_promotional_content(actor,(item->>'id')::uuid,'boost','save',item);
 perform public.change_promotional_content(actor,null,'boost','save',item||'{"placement":"event","target_id":"85000000-0000-4000-8000-000000000005"}');
 if (select count(*) from public.read_promotional_content(false,now()))<>2 then raise exception 'Eligible event boost missing'; end if;
 begin
  perform public.change_promotional_content('85000000-0000-4000-8000-000000000003',null,'announcement','save',item);
  raise exception 'Customer could write through service RPC';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
 if (public.app_command('create_booking',jsonb_build_object('kind','package','package_id','85000000-0000-4000-8000-000000000002','resource_id','85000000-0000-4000-8000-000000000004','starts_at',now()+interval '10 days','guests',2,'idempotency_key','boost-price-proof'))->>'total_centavos')::integer<>2000 then raise exception 'Boost changed the authoritative booking quote'; end if;
end $$;
reset role;
update public.packages set published=false where id='85000000-0000-4000-8000-000000000002';
set local role service_role;
do $$ begin
 if exists(select from public.read_promotional_content(true,now())) then raise exception 'Unpublished target boost leaked'; end if;
 begin
  perform public.change_promotional_content('85000000-0000-4000-8000-000000000001',null,'boost','save','{"title":"Invalid","message":"Hidden","audience":"public","status":"published","placement":"package","target_id":"85000000-0000-4000-8000-000000000002"}');
  raise exception 'Unpublished target accepted';
 exception when raise_exception then if sqlerrm not like 'INVALID:%' then raise; end if; end;
end $$;
reset role;
update public.packages set archived=true,published=true where id='85000000-0000-4000-8000-000000000002';
set local role service_role;
do $$ begin
 if exists(select from public.read_promotional_content(true,now())) then raise exception 'Archived target boost leaked'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('anon','public.promotional_content','SELECT') or has_function_privilege('authenticated','public.change_promotional_content(uuid,uuid,text,text,jsonb)','EXECUTE') then raise exception 'Client privilege leak'; end if;
 if (select count(*) from public.audit_log where actor_id='85000000-0000-4000-8000-000000000001' and actor_role='super_admin' and entity_type='promotional_content')<>8 then raise exception 'Missing promo audits'; end if;
end $$;
update public.profiles set active=false where id='85000000-0000-4000-8000-000000000001';
set local role service_role;
do $$ begin
 begin
  perform public.change_promotional_content('85000000-0000-4000-8000-000000000001',null,'announcement','save','{}');
  raise exception 'Inactive Super Admin accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;


