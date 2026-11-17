begin;
insert into auth.users(id,email) values ('86000000-0000-4000-8000-000000000001','internal-editor@example.test');
update public.profiles set role='super_admin' where id='86000000-0000-4000-8000-000000000001';
insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published) values ('86000000-0000-4000-8000-000000000002','Internal target',1000,1,10,true);
set local role service_role;
do $$
declare actor uuid:='86000000-0000-4000-8000-000000000001'; item jsonb; boost jsonb;
begin
 item:=public.change_promotional_content(actor,null,'announcement','save','{"title":"Internal","message":"Team only","audience":"staff_admin","status":"published","placement":"announcement"}');
 boost:=public.change_promotional_content(actor,null,'boost','save','{"title":"Internal boost","message":"Team only","audience":"staff_admin","status":"published","placement":"package","target_id":"86000000-0000-4000-8000-000000000002"}');
 if exists(select from public.read_promotional_content(true,now())) then raise exception 'Internal copy leaked to customers or guests'; end if;
 if exists(select from public.read_promotional_content(false,now())) then raise exception 'Internal copy leaked to other roles'; end if;
 if (select count(*) from public.read_promotional_content(false,now(),true))<>2 then raise exception 'Internal copy missing for staff/admin'; end if;
 perform public.change_promotional_content(actor,(item->>'id')::uuid,'announcement','save',item||'{"status":"draft"}');
 if exists(select from public.read_promotional_content(false,now(),true) where kind='announcement') then raise exception 'Internal draft leaked'; end if;
 perform public.change_promotional_content(actor,(item->>'id')::uuid,'announcement','save',item||'{"starts_at":"2026-11-20T00:00:00+08:00","ends_at":"2026-11-21T00:00:00+08:00"}');
 if exists(select from public.read_promotional_content(false,'2026-11-19T15:59:59Z',true) where kind='announcement') then raise exception 'Future internal announcement leaked'; end if;
 if not exists(select from public.read_promotional_content(false,'2026-11-19T16:00:00Z',true) where kind='announcement') then raise exception 'Internal start not inclusive'; end if;
 if exists(select from public.read_promotional_content(false,'2026-11-20T16:00:00Z',true) where kind='announcement') then raise exception 'Expired internal announcement leaked'; end if;
 perform public.change_promotional_content(actor,(item->>'id')::uuid,'announcement','archive','{}');
 if exists(select from public.read_promotional_content(false,'2026-11-19T16:00:00Z',true) where kind='announcement') then raise exception 'Archived internal announcement leaked'; end if;
end $$;
reset role;
update public.packages set published=false where id='86000000-0000-4000-8000-000000000002';
set local role service_role;
do $$ begin
 if exists(select from public.read_promotional_content(false,now(),true)) then raise exception 'Internal boost with unpublished target leaked'; end if;
end $$;
reset role;
do $$ begin
 if has_function_privilege('anon','public.read_promotional_content(boolean,timestamptz,boolean)','EXECUTE') or has_function_privilege('authenticated','public.read_promotional_content(boolean,timestamptz,boolean)','EXECUTE') then raise exception 'Direct client audience flag exposed'; end if;
end $$;
rollback;
