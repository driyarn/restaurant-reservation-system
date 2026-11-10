-- Run against a disposable database, or in this rollback transaction.
begin;
insert into auth.users (id, email, raw_user_meta_data) values
 ('a3000000-0000-4000-8000-000000000001', 'audit-staff@example.invalid', '{"display_name":"Audit Staff"}'),
 ('a3000000-0000-4000-8000-000000000002', 'audit-admin@example.invalid', '{"display_name":"Audit Admin"}'),
 ('a3000000-0000-4000-8000-000000000003', 'audit-super@example.invalid', '{"display_name":"Audit Super Admin"}'),
 ('a3000000-0000-4000-8000-000000000004', 'audit-customer@example.invalid', '{"display_name":"Audit Customer"}'),
 ('a3000000-0000-4000-8000-000000000005', 'audit-operator@example.invalid', '{"display_name":"Audit Operator"}');
update public.profiles set role = 'staff' where id in
 ('a3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000005');
update public.profiles set role = 'admin' where id = 'a3000000-0000-4000-8000-000000000002';
update public.profiles set role = 'super_admin' where id = 'a3000000-0000-4000-8000-000000000003';

-- Simulate records written before actor role was captured.
alter table public.audit_log disable trigger snapshot_actor_role;
insert into public.audit_log (actor_id, action, entity_type)
 values ('a3000000-0000-4000-8000-000000000001', 'confirm', 'bookings');
alter table public.audit_log enable trigger snapshot_actor_role;

insert into public.audit_log (id, actor_id, action, entity_type, details) values
 ('b3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001', 'confirm', 'bookings', '{"private":"confidential-marker"}'),
 ('b3000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000002', 'confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000003', 'confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000004', 'a3000000-0000-4000-8000-000000000004', 'confirm', 'bookings', '{}'),
 ('b3000000-0000-4000-8000-000000000005', 'a3000000-0000-4000-8000-000000000001', 'confirm', 'events', '{}'),
 ('b3000000-0000-4000-8000-000000000006', 'a3000000-0000-4000-8000-000000000001', 'cancel', 'bookings', '{}');

update public.profiles set role = 'admin' where id = 'a3000000-0000-4000-8000-000000000001';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000002', true);
do $$
declare
  response jsonb;
begin
  response := public.app_read('audit', '{"module":"bookings","q":"CONFIRM","role":"staff"}');
  if response->>'total' <> '1' or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000001'
    or response#>>'{rows,0,actor_role}' <> 'staff' or response#>'{rows,0}' ? 'details' then
    raise exception 'Admin result did not preserve staff scope and snapshot';
  end if;
  if public.app_read('audit', '{"role":"admin"}')->>'total' <> '0'
    or public.app_read('audit', '{"q":"confidential-marker"}')->>'total' <> '0' then
    raise exception 'Role or private text filter expanded Admin scope';
  end if;
  begin
    perform public.app_read('audit', '{"role":"super_admin"}');
    raise exception 'Accepted forged role filter';
  exception when raise_exception then
    if sqlerrm not like 'INVALID:%' then raise; end if;
  end;
  begin
    perform details from public.audit_log;
    raise exception 'Admin could read raw audit table';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'a3000000-0000-4000-8000-000000000003', true);
do $$
declare
  response jsonb := public.app_read('audit', '{"module":"bookings","q":"confirm"}');
  export_data jsonb := public.app_read('audit', '{"module":"bookings","q":"confirm","export":true}');
begin
  if response->>'total' <> '2' or response->'rows' <> export_data->'rows'
    or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000002'
    or response#>>'{rows,1,id}' <> 'b3000000-0000-4000-8000-000000000001' then
    raise exception 'Super Admin list/export scoped results differ';
  end if;
  response := public.app_read('audit', '{"module":"bookings","q":"confirm","limit":1,"offset":1}');
  if response->>'total' <> '2' or jsonb_array_length(response->'rows') <> 1
    or response#>>'{rows,0,id}' <> 'b3000000-0000-4000-8000-000000000001' then
    raise exception 'Audit pagination failed';
  end if;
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
