begin;

insert into auth.users(id,email)
values ('86000000-0000-4000-8000-000000000001','promotional-audit@example.test');
update public.profiles set display_name='Promotion editor',role='super_admin',active=true
where id='86000000-0000-4000-8000-000000000001';

-- Generate actual promotion activity through the service-only write RPC.
set local role service_role;
do $$
declare item jsonb; item_id uuid; n integer;
begin
 for n in 1..26 loop
  item:=public.change_promotional_content('86000000-0000-4000-8000-000000000001',item_id,'announcement','save',
   '{"title":"Audit promotion","message":"Announcement copy","audience":"public","status":"draft","placement":"announcement"}');
  item_id:=(item->>'id')::uuid;
 end loop;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"86000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select set_config('request.jwt.claim.sub','86000000-0000-4000-8000-000000000001',true);
do $$
declare
 first_page jsonb:=public.app_read('audit','{"module":"promotional_content","role":"super_admin","limit":25}');
 second_page jsonb:=public.app_read('audit','{"module":"promotional_content","role":"super_admin","limit":25,"offset":25}');
 exported jsonb:=public.app_read('audit','{"module":"promotional_content","role":"super_admin","export":true}');
 row jsonb;
begin
 if first_page->>'total'<>'26' or jsonb_array_length(first_page->'rows')<>25
  or jsonb_array_length(second_page->'rows')<>1
  or (first_page->'rows')||(second_page->'rows')<>exported->'rows'
  or exported#>>'{counts,super_admin}'<>'26' then
  raise exception 'Promotional Content pagination/export lost real promotion activity';
 end if;
 for row in select value from jsonb_array_elements(exported->'rows') loop
  if row->>'module'<>'promotional_content' or row->>'actor_role'<>'super_admin'
   or row->>'actor_id'<>'86000000-0000-4000-8000-000000000001'
   or row->>'action' not in ('create','update') then
   raise exception 'Promotional Content reader changed module or actor snapshot';
  end if;
 end loop;
end $$;
reset role;

update public.profiles set role='admin' where id='86000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$
begin
 if public.app_read('audit','{"module":"promotional_content"}')->>'total'<>'0'
  or public.app_read('audit','{"module":"promotional_content","role":"super_admin","export":true}')->>'total'<>'0' then
  raise exception 'Promotional Content filter expanded Admin scope beyond Staff';
 end if;
end $$;
reset role;

rollback;
