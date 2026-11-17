begin;

insert into auth.users (id, email, email_confirmed_at) values
 ('73000000-0000-4000-8000-000000000001', 'pending-super@example.test', now()),
 ('73000000-0000-4000-8000-000000000002', 'ordinary-customer@example.test', now());
update public.profiles set role = 'super_admin' where id = '73000000-0000-4000-8000-000000000001';

set local role service_role;
select public.reserve_user_provisioning('73000000-0000-4000-8000-000000000001', 'pending-staff@example.test', 'Old Name', 'staff');
select public.reserve_user_provisioning('73000000-0000-4000-8000-000000000001', 'pending-admin@example.test', 'Pending Admin', 'admin');
select public.reserve_user_provisioning('73000000-0000-4000-8000-000000000001', 'forged@example.test', 'Forged Invite', 'admin');
reset role;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
select case role when 'staff' then '73000000-0000-4000-8000-000000000003'::uuid
 else '73000000-0000-4000-8000-000000000004'::uuid end,
 email, now(), jsonb_build_object('operations_invitation_id', invitation_id),
 jsonb_build_object('role', 'super_admin', 'display_name', 'Untrusted Name')
from private.user_provisioning where email in ('pending-staff@example.test', 'pending-admin@example.test');

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select '73000000-0000-4000-8000-000000000005', email, now(),
 jsonb_build_object('operations_invitation_id', invitation_id, 'role', 'admin')
from private.user_provisioning where email = 'forged@example.test';

do $$
begin
 if not exists (select 1 from public.profiles where id = '73000000-0000-4000-8000-000000000003'
   and role = 'staff' and not active and display_name = 'Old Name')
 or not exists (select 1 from public.profiles where id = '73000000-0000-4000-8000-000000000004'
   and role = 'admin' and not active and display_name = 'Pending Admin') then
   raise exception 'Trusted invitations must begin with intended role and inactive status';
 end if;
 if exists (select 1 from public.profiles where id in ('73000000-0000-4000-8000-000000000002',
   '73000000-0000-4000-8000-000000000005') and (role <> 'customer' or not active)) then
   raise exception 'Ordinary signups or untrusted user metadata changed authorization';
 end if;
 begin
   insert into auth.users (id, email, raw_app_meta_data) values
     ('73000000-0000-4000-8000-000000000006', 'unmatched@example.test',
      '{"operations_invitation_id":"not-a-valid-uuid"}');
   raise exception 'Unmatched trusted marker did not fail closed';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT: The invitation%' then raise; end if;
 end;
end;
$$;

-- Model the pre-fix unsent Customer profile, without changing the owned Auth marker.
update public.profiles set role = 'customer', active = true
where id = '73000000-0000-4000-8000-000000000003';

set local role service_role;
do $$
declare
 actor uuid := '73000000-0000-4000-8000-000000000001';
 target uuid := '73000000-0000-4000-8000-000000000003';
 invitation jsonb;
 invite_id uuid;
 claim_id uuid;
begin
 invitation := public.reserve_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'staff');
 invite_id := (invitation->>'invitation_id')::uuid;
 begin
   perform public.reserve_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'admin');
   raise exception 'Pending role unexpectedly changed';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT:%' then raise; end if;
 end;
 begin
   perform public.reserve_user_provisioning(actor, 'forged@example.test', 'New Forged Name', 'admin');
   raise exception 'Forged identity recovered';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT:%' then raise; end if;
 end;
 claim_id := (public.claim_user_provisioning_setup(actor, 'pending-staff@example.test', invite_id, target)->>'claim_id')::uuid;
 perform public.record_user_provisioning_setup(actor, 'pending-staff@example.test', invite_id, target, claim_id, false);
 begin
   perform public.complete_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'staff', invite_id);
   raise exception 'Failed email activated the invitation';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT: The setup email must%' then raise; end if;
 end;
end;
$$;
reset role;

do $$
begin
 if not exists (select 1 from public.profiles where id = '73000000-0000-4000-8000-000000000003'
   and role = 'staff' and not active and display_name = 'Corrected Name') then
   raise exception 'Retry or mail failure did not preserve inactive intended role';
 end if;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"73000000-0000-4000-8000-000000000003"}', true);
do $$ begin
 if private.current_role() is not null then raise exception 'Pending invitation has operational access'; end if;
end $$;
select set_config('request.jwt.claims', '{}', true);

set local role service_role;
do $$
declare
 actor uuid := '73000000-0000-4000-8000-000000000001';
 invitation jsonb;
 invite_id uuid;
 claim_id uuid;
 completed jsonb;
begin
 invitation := public.reserve_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'staff');
 invite_id := (invitation->>'invitation_id')::uuid;
 claim_id := (public.claim_user_provisioning_setup(actor, 'pending-staff@example.test', invite_id,
   '73000000-0000-4000-8000-000000000003')->>'claim_id')::uuid;
 perform public.record_user_provisioning_setup(actor, 'pending-staff@example.test', invite_id,
   '73000000-0000-4000-8000-000000000003', claim_id, true);
 completed := public.complete_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'staff', invite_id);
 if completed->>'role' <> 'staff' or completed->>'active' <> 'true' then
   raise exception 'Sent email did not enable completion';
 end if;
 perform public.complete_user_provisioning(actor, 'pending-staff@example.test', 'Corrected Name', 'staff', invite_id);
 begin
   perform public.reserve_user_provisioning(actor, 'pending-staff@example.test', 'Changed Completed Name', 'staff');
   raise exception 'Completed invitation details unexpectedly changed';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT:%' then raise; end if;
 end;
end;
$$;
reset role;

-- Even an email already recorded as sent cannot activate a changed Auth identity.
do $$
declare
 actor uuid := '73000000-0000-4000-8000-000000000001';
 target uuid := '73000000-0000-4000-8000-000000000004';
 invite_id uuid;
 claim_id uuid;
 completed jsonb;
begin
 invite_id := (public.reserve_user_provisioning(actor, 'pending-admin@example.test',
   'Pending Admin', 'admin')->>'invitation_id')::uuid;
 claim_id := (public.claim_user_provisioning_setup(actor, 'pending-admin@example.test',
   invite_id, target)->>'claim_id')::uuid;
 perform public.record_user_provisioning_setup(actor, 'pending-admin@example.test', invite_id, target, claim_id, true);
 update auth.users set raw_app_meta_data = '{}' where id = target;
 begin
   perform public.complete_user_provisioning(actor, 'pending-admin@example.test', 'Pending Admin', 'admin', invite_id);
   raise exception 'Completion accepted a changed identity marker';
 exception when raise_exception then
   if sqlerrm not like 'CONFLICT: The invitation%' then raise; end if;
 end;
 if exists (select 1 from public.profiles where id = target and active) then
   raise exception 'Rejected completion activated pending Admin';
 end if;
 update auth.users set raw_app_meta_data = jsonb_build_object('operations_invitation_id', invite_id) where id = target;
 completed := public.complete_user_provisioning(actor, 'pending-admin@example.test', 'Pending Admin', 'admin', invite_id);
 if completed->>'role' <> 'admin' or completed->>'active' <> 'true' then
   raise exception 'Valid email-backed Admin completion failed';
 end if;
end $$;

do $$ begin
 if (select count(*) from public.audit_log where action = 'provision_user'
     and entity_id = '73000000-0000-4000-8000-000000000003') <> 1 then
   raise exception 'Completion was not idempotent';
 end if;
 if has_function_privilege('authenticated', 'private.new_profile()', 'EXECUTE')
   or has_function_privilege('anon', 'private.reserve_user_provisioning(uuid,text,text,text)', 'EXECUTE')
   or has_table_privilege('authenticated', 'private.user_provisioning', 'UPDATE') then
   raise exception 'Provisioning privileges leaked';
 end if;
end $$;

rollback;
select 'Pending invitation state and email-only completion passed' as result;
