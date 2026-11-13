begin;

insert into auth.users (id, email, email_confirmed_at) values
 ('72000000-0000-4000-8000-000000000001', 'first@example.test', now()),
 ('72000000-0000-4000-8000-000000000002', 'admin@example.test', now()),
 ('72000000-0000-4000-8000-000000000003', 'unverified@example.test', null),
 ('72000000-0000-4000-8000-000000000004', 'customer@example.test', now());
update public.profiles set role = 'admin' where id = '72000000-0000-4000-8000-000000000002';

do $$
begin
  if has_function_privilege('authenticated', 'public.reserve_user_provisioning(uuid,text,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.complete_user_provisioning(uuid,text,text,text,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.bootstrap_super_admin(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'private.bootstrap_super_admin(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.claim_user_provisioning_setup(uuid,text,uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'private.record_user_provisioning_setup(uuid,text,uuid,uuid,uuid,boolean)', 'EXECUTE')
     or has_table_privilege('authenticated', 'private.user_provisioning', 'SELECT') then
    raise exception 'Provisioning access leaked to clients';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  super_id uuid := '72000000-0000-4000-8000-000000000001';
  admin_id uuid := '72000000-0000-4000-8000-000000000002';
begin
  begin
    perform public.bootstrap_super_admin('unverified@example.test');
    raise exception 'Unverified bootstrap unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'INVALID:%' then raise; end if;
  end;
  begin
    perform public.bootstrap_super_admin('admin@example.test');
    raise exception 'Existing Admin was eligible for bootstrap';
  exception when raise_exception then
    if sqlerrm not like 'INVALID:%' then raise; end if;
  end;
  if public.bootstrap_super_admin(' FIRST@example.test ')->>'id' <> super_id::text then
    raise exception 'Bootstrap returned the wrong identity';
  end if;
  perform public.bootstrap_super_admin('first@example.test');
  begin
    perform public.bootstrap_super_admin('admin@example.test');
    raise exception 'Second bootstrap unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT:%' then raise; end if;
  end;
  begin
    perform public.reserve_user_provisioning(admin_id, 'new@example.test', 'New Staff', 'staff');
    raise exception 'Admin reservation unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'FORBIDDEN:%' then raise; end if;
  end;
  begin
    perform public.reserve_user_provisioning(super_id, 'customer@example.test', 'Existing', 'admin');
    raise exception 'Existing identity unexpectedly reserved';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT:%' then raise; end if;
  end;
end;
$$;

select public.reserve_user_provisioning('72000000-0000-4000-8000-000000000001', 'NEW@example.test', 'New Staff', 'staff');
select public.reserve_user_provisioning('72000000-0000-4000-8000-000000000001', 'race@example.test', 'Racing signup', 'admin');
reset role;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
select '72000000-0000-4000-8000-000000000005', email, now(),
  jsonb_build_object('operations_invitation_id', invitation_id)
from private.user_provisioning where email = 'new@example.test';

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select '72000000-0000-4000-8000-000000000006', email, now(),
  jsonb_build_object('operations_invitation_id', invitation_id, 'role', 'admin')
from private.user_provisioning where email = 'race@example.test';

-- Simulate a prior sender exiting without releasing its claim.
update private.user_provisioning
set setup_claim_id = '72000000-0000-4000-8000-000000000007',
    setup_claim_until = clock_timestamp() - interval '1 second'
where email = 'new@example.test';

set local role service_role;
do $$
declare
  super_id uuid := '72000000-0000-4000-8000-000000000001';
  new_id uuid := '72000000-0000-4000-8000-000000000005';
  invitation jsonb;
  invite_id uuid;
  claim_id uuid;
  next_claim_id uuid;
begin
  begin
    perform public.reserve_user_provisioning(super_id, 'race@example.test', 'Racing signup', 'admin');
    raise exception 'Public signup with forged user metadata was recovered';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT:%' then raise; end if;
  end;
  invitation := public.reserve_user_provisioning(super_id, ' new@example.test ', 'New Staff', 'staff');
  if invitation->>'user_id' is distinct from new_id::text then
    raise exception 'Auth identity was not recovered';
  end if;
  invite_id := (invitation->>'invitation_id')::uuid;
  begin
    perform public.complete_user_provisioning(super_id, 'new@example.test', 'New Staff', 'staff', invite_id);
    raise exception 'Provisioning without setup email succeeded';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT: The setup email must%' then raise; end if;
  end;
  begin
    perform public.claim_user_provisioning_setup(super_id, 'new@example.test', invite_id, super_id);
    raise exception 'Unrelated identity claimed the setup email';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT: The invitation%' then raise; end if;
  end;
  claim_id := (public.claim_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id)->>'claim_id')::uuid;
  if claim_id is null or claim_id = '72000000-0000-4000-8000-000000000007' then
    raise exception 'Expired setup email claim was not replaced';
  end if;
  begin
    perform public.claim_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id);
    raise exception 'Concurrent setup email claim unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT: A setup email%' then raise; end if;
  end;
  perform public.record_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id, claim_id, false);
  next_claim_id := (public.claim_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id)->>'claim_id')::uuid;
  if next_claim_id is null or next_claim_id = claim_id then
    raise exception 'Email failure did not release the claim';
  end if;
  begin
    perform public.record_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id, claim_id, true);
    raise exception 'A stale claim successfully reported delivery';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT: The setup email claim%' then raise; end if;
  end;
  perform public.record_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id, next_claim_id, true);
  if public.claim_user_provisioning_setup(super_id, 'new@example.test', invite_id, new_id)->>'sent' is distinct from 'true' then
    raise exception 'Setup email success was not persisted';
  end if;
  begin
    perform public.complete_user_provisioning(super_id, 'new@example.test', 'New Staff', 'admin', invite_id);
    raise exception 'Mismatched role unexpectedly provisioned';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT:%' then raise; end if;
  end;
  if public.complete_user_provisioning(super_id, 'new@example.test', 'New Staff', 'staff', invite_id)->>'role' <> 'staff' then
    raise exception 'Staff was not provisioned';
  end if;
  perform public.complete_user_provisioning(super_id, 'new@example.test', 'New Staff', 'staff', invite_id);
end;
$$;
reset role;

do $$
begin
  if (select role from public.profiles where id = '72000000-0000-4000-8000-000000000002') <> 'admin'
     or (select role from public.profiles where id = '72000000-0000-4000-8000-000000000006') <> 'customer'
     or (select count(*) from public.audit_log where action = 'bootstrap_super_admin') <> 1
     or (select count(*) from public.audit_log where action = 'provision_user') <> 1 then
    raise exception 'Provisioning changed an unrelated profile or produced unexpected audits';
  end if;
end;
$$;

rollback;
select 'User provisioning and Super Admin bootstrap passed' as result;
