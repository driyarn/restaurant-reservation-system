-- Run against a disposable database, or in this rollback transaction.
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('a3000000-0000-4000-8000-000000000001', 'audit-staff@example.invalid', '{"display_name":"Audit Staff"}'),
 ('a3000000-0000-4000-8000-000000000002', 'audit-admin@example.invalid', '{"display_name":"Audit Admin"}'),
 ('a3000000-0000-4000-8000-000000000003', 'audit-super@example.invalid', '{"display_name":"Audit Super Admin"}'),
 ('a3000000-0000-4000-8000-000000000004', 'audit-customer@example.invalid', '{"display_name":"Audit Customer"}'),
 ('a3000000-0000-4000-8000-000000000005', 'audit-operator@example.invalid', '{"display_name":"Audit Operator"}'),
 ('a3000000-0000-4000-8000-000000000006', 'audit-other-super@example.invalid', '{"display_name":"Other Audit Super"}');
update public.profiles set role = 'staff' where id in
 ('a3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000005');
update public.profiles set role = 'admin' where id = 'a3000000-0000-4000-8000-000000000002';
update public.profiles set role = 'super_admin' where id in ('a3000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000006');

-- Simulate records written before actor role was captured.
alter table public.audit_log disable trigger snapshot_actor_role;
insert into public.audit_log (actor_id, action, entity_type)
 values ('a3000000-0000-4000-8000-000000000001', 'bug43_confirm', 'bookings');
alter table public.audit_log enable trigger snapshot_actor_role;

insert into public.audit_log (id, actor_id, action, entity_type, details) values
 ('b3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'bug43_confirm', 'bookings', '{"private":"bug43-private-marker-20261116"}'),
 ('b3000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000002', 'bug43_confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000003', 'bug43_confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000004', 'a3000000-0000-4000-8000-000000000004', 'bug43_confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000005', 'a3000000-0000-4000-8000-000000000001', 'bug43_confirm', 'events', '{}'),
 ('b3000000-0000-4000-8000-000000000006', 'a3000000-0000-4000-8000-000000000001', 'cancel', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000007', 'a3000000-0000-4000-8000-000000000006', 'bug43_confirm', 'bookings', '{}');

update public.profiles set role = 'admin' where id = 'a3000000-0000-4000-8000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000002', true);
do $$
declare
  response jsonb;
begin
  response := public.app_read('audit', '{"module":"bookings","q":"BUG43_CONFIRM","role":"staff"}');
  if response->>'total' <> '1' or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000001'
    or response#>>'{rows,0,actor_role}' <> 'staff' or response#>'{rows,0}' ? 'details' then
    raise exception 'Admin result did not preserve staff scope and snapshot';
  end if;
  response := public.app_read('audit', '{"module":"bookings","q":"bug43_confirm"}');
  if response->>'total' <> '2' or response#>>'{counts,admin}' <> '1'
    or response#>>'{counts,staff}' <> '1' or response#>>'{counts,super_admin}' <> '0'
    or response->'rows' <> public.app_read('audit', '{"module":"bookings","q":"bug43_confirm","export":true}')->'rows' then
    raise exception 'Admin list/export must include Staff and Admin snapshots only';
  end if;
  response := public.app_read('audit', '{"role":"admin","module":"bookings","q":"bug43_confirm"}');
  if response->>'total' <> '1' or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000002'
    or response->'rows' <> public.app_read('audit', '{"role":"admin","module":"bookings","q":"bug43_confirm","export":true}')->'rows' then
    raise exception 'Admin role filter must include Admin actions in list and export';
  end if;
  response := public.app_read('audit', '{"module":"bookings","q":"bug43_confirm","limit":1,"offset":1}');
  if response->>'total' <> '2' or jsonb_array_length(response->'rows') <> 1
    or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000001' then
    raise exception 'Admin pagination must use the expanded role scope';
  end if;
  if public.app_read('audit', '{"q":"bug43-private-marker-20261116"}')->>'total' <> '0' then
    raise exception 'Private audit details were searchable by Admin';
  end if;
  if public.app_read('audit', '{"role":"super_admin"}')->>'total' <> '0'
    or public.app_read('audit', '{"role":"super_admin","export":true}')->>'total' <> '0' then
    raise exception 'Super Admin filter expanded Admin scope';
  end if;
  begin
    perform details from public.audit_log;
    raise exception 'Admin could read raw audit table';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000001', true);
do $$
begin
  if public.app_read('audit', '{"role":"admin","module":"bookings","q":"bug43_confirm"}')->>'total' <> '1' then
    raise exception 'Admin cannot see another Admin activity';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000003', true);
do $$
declare
  response jsonb := public.app_read('audit', '{"module":"bookings","q":"bug43_confirm"}');
  export_data jsonb := public.app_read('audit', '{"module":"bookings","q":"bug43_confirm","export":true}');
begin
  if response->>'total' <> '4' or response->'rows' <> export_data->'rows'
    or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000007'
    or response#>>'{rows,1,id}' <> 'b3000000-0000-4000-8000-000000000003'
    or response#>>'{counts,super_admin}' <> '2' or response#>>'{counts,admin}' <> '1'
    or response#>>'{counts,staff}' <> '1' then
    raise exception 'Super Admin list/export scoped results differ';
  end if;
  response := public.app_read('audit', '{"module":"bookings","q":"bug43_confirm","limit":1,"offset":1}');
  if response->>'total' <> '4' or jsonb_array_length(response->'rows') <> 1
    or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000003' then
    raise exception 'Audit pagination failed';
  end if;
  response := public.app_read('audit', '{"role":"super_admin","module":"bookings","q":"bug43_confirm"}');
  export_data := public.app_read('audit', '{"role":"super_admin","module":"bookings","q":"bug43_confirm","export":true}');
  if response->>'total' <> '2' or response->'rows' <> export_data->'rows'
    or response#>>'{rows,0,actor_id}' <> 'a3000000-0000-4000-8000-000000000006'
    or response#>>'{rows,1,actor_id}' <> 'a3000000-0000-4000-8000-000000000003' then
    raise exception 'Super Admin role filter must include own and other Super Admin activity';
  end if;
  response := public.app_read('audit', '{"q":"bug43-private-marker-20261116"}');
  if response->>'total' <> '0' then raise exception 'Private audit details were searchable'; end if;
  begin
    perform details from public.audit_log;
    raise exception 'Super Admin could read raw audit table';
  exception when insufficient_privilege then null;
  end;
end;
$$;

do $$
declare
  user_id text;
begin
  foreach user_id in array array['a3000000-0000-4000-8000-000000000004','a3000000-0000-4000-8000-000000000005']
  loop
    perform set_config('request.jwt.claim.sub', user_id, true);
    begin
      perform public.app_read('audit', '{"role":"staff","export":true}');
      raise exception 'Unprivileged actor could read audit';
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;
reset role;
rollback;
