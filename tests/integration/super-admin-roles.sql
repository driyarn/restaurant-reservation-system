-- Use an isolated test database. Fixtures and mutations roll back.
begin;
do $test$
declare
  admin_id uuid := gen_random_uuid();
  super_id uuid := gen_random_uuid();
  staff_id uuid := gen_random_uuid();
  customer_id uuid := gen_random_uuid();
  package_id uuid := gen_random_uuid();
  archived_id uuid := gen_random_uuid();
  resource_id uuid := gen_random_uuid();
  old_resource_id uuid := gen_random_uuid();
  event_id uuid := gen_random_uuid();
  old_event_id uuid := gen_random_uuid();
  old_booking_id uuid := gen_random_uuid();
  b_id uuid;
  payment_id uuid;
  ticket_code uuid;
  actor_id uuid;
  action text;
  requested_role text;
  payload jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous)
  select id,id || '@example.invalid','{"role":"super_admin"}'::jsonb,false
  from unnest(array[admin_id,super_id,staff_id,customer_id]) as fixture(id);
  update public.profiles set role='admin' where id=admin_id;
  update public.profiles set role='staff' where id=staff_id;
  insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published,archived) values
    (package_id,'Published test package',10000,1,10,true,false),
    (archived_id,'Archived test package',10000,1,10,false,true);
  insert into public.resources(id,label,kind,capacity) values (resource_id,'Test private room','private_room',10);
  insert into public.events(id,package_id,title,starts_at,ends_at,capacity,published)
  values(event_id,package_id,'Role test event',now()+interval '2 days',now()+interval '2 days 2 hours',10,true);
  insert into public.resources(id,label,capacity,active,archived)
  values(old_resource_id,'Archived dining room',10,false,true);
  insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,archived)
  values(old_event_id,archived_id,old_resource_id,'Historic dinner','Old venue',now()-interval '2 days',now()-interval '47 hours',10,true);
  insert into public.bookings(id,customer_id,created_by,source,kind,package_id,event_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key)
  values(old_booking_id,customer_id,customer_id,'customer','event',archived_id,old_event_id,now()-interval '2 days',now()-interval '47 hours',1,'completed','Archived test package',10000,10000,'role-history-booking');
  insert into public.tickets(booking_id,event_id,guest_number,status)
  values(old_booking_id,old_event_id,1,'used');

  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  foreach action in array array['archive_record','unarchive_record','upsert_event','update_user'] loop
    payload := case action
      when 'update_user' then jsonb_build_object('id',staff_id,'role','admin','reason','Attempt promotion')
      when 'upsert_event' then jsonb_build_object('id',event_id,'package_id',package_id,'title','Changed','starts_at',now()+interval '2 days','ends_at',now()+interval '2 days 2 hours','capacity',10,'published',true)
      else jsonb_build_object('table','packages','id',case when action='archive_record' then package_id else archived_id end,'reason','Attempt catalog change')
    end;
    begin
      perform public.app_command(action,payload);
      raise exception 'Admin executed %',action;
    exception when raise_exception then
      if sqlerrm not like 'FORBIDDEN:%' then raise; end if;
    end;
  end loop;
  update public.packages p set title='Admin edit' where p.id=package_id;
  if found then raise exception 'Admin updated Catalog directly'; end if;
  begin
    insert into public.resources(label,capacity) values ('Unauthorized insert',5);
    raise exception 'Admin inserted into Catalog directly';
  exception when insufficient_privilege then null;
  end;
  if not exists(select 1 from public.admin_user_emails(array[customer_id])) then raise exception 'Admin email lookup denied'; end if;

  foreach actor_id in array array[admin_id,staff_id,customer_id] loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_id,'role','authenticated')::text,true);
    if not exists(select 1 from public.packages p where p.id=package_id) then
      raise exception 'Catalog read scope is incorrect for %',actor_id;
    end if;
    if actor_id=customer_id then
      if exists(select 1 from public.packages p where p.id=archived_id)
         or exists(select 1 from public.events e where e.id=old_event_id)
         or exists(select 1 from public.resources r where r.id=old_resource_id) then
        raise exception 'Customer can read archived offerings';
      end if;
    elsif not exists(
      select 1 from public.tickets t
      join public.bookings b on b.id=t.booking_id
      join public.events e on e.id=t.event_id
      join public.resources r on r.id=e.resource_id
      join public.packages p on p.id=b.package_id
      where b.id=old_booking_id and e.title='Historic dinner' and e.venue='Old venue'
        and r.label='Archived dining room' and p.title='Archived test package'
    ) then
      raise exception 'Archived ticket history metadata hidden from %',actor_id;
    end if;
  end loop;
  if (select role from public.profiles where id=customer_id) is distinct from 'customer'
      or exists(select 1 from public.profiles where id=staff_id) then
    raise exception 'Customer signup or profile isolation failed';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  if not exists(select 1 from public.profiles where id=customer_id)
      or exists(select 1 from public.profiles where id=admin_id) then raise exception 'Staff profile scope changed'; end if;

  execute 'reset role';
  update public.profiles set role='super_admin' where id=super_id;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',super_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if not exists(select 1 from public.packages p where p.id=archived_id) then raise exception 'Super Admin cannot read archives'; end if;
  if not exists(select 1 from public.admin_user_emails(array[customer_id])) then raise exception 'Super Admin email lookup denied'; end if;
  update public.packages p set title='Super Admin edit' where p.id=package_id;
  if not found then raise exception 'Super Admin Catalog write denied'; end if;
  perform public.app_command('unarchive_record',jsonb_build_object('table','packages','id',archived_id,'reason','Review restored package'));
  perform public.app_read('accounting',jsonb_build_object('from',current_date,'to',current_date));
  insert into public.expenses(package_id,category,description,amount_centavos,incurred_on,created_by)
    values(package_id,'Test','Accounting access test',100,current_date,super_id);

  perform public.app_command('update_user',jsonb_build_object('id',staff_id,'role','admin','reason','Promote staff'));
  perform public.app_command('update_user',jsonb_build_object('id',staff_id,'role','staff','active',false,'reason','Deactivate staff'));
  foreach requested_role in array array['customer','super_admin',null] loop
    begin
      perform public.app_command('update_user',jsonb_build_object('id',staff_id,'role',requested_role,'reason','Forbidden role'));
      raise exception 'Super Admin assigned a forbidden role';
    exception when raise_exception then
      if sqlerrm not like 'FORBIDDEN:%' then raise; end if;
    end;
  end loop;
  foreach actor_id in array array[customer_id,super_id] loop
    begin
      perform public.app_command('update_user',jsonb_build_object('id',actor_id,'active',false,'reason','Forbidden target'));
      raise exception 'Super Admin edited a protected target';
    exception when raise_exception then
      if sqlerrm not like 'FORBIDDEN:%' then raise; end if;
    end;
  end loop;

  b_id := (public.app_command('create_booking',jsonb_build_object('kind','package','customer_id',customer_id,
    'package_id',package_id,'resource_id',resource_id,'starts_at',now()+interval '2 days','guests',1,
    'idempotency_key','role-test-package')) ->> 'id')::uuid;
  if not exists(select 1 from public.bookings b where b.id=b_id) then raise exception 'Super Admin booking read denied'; end if;
  perform public.app_command('confirm_booking',jsonb_build_object('id',b_id));
  payment_id := (public.app_command('record_cash_payment',jsonb_build_object('booking_id',b_id,
    'amount_centavos',10000,'idempotency_key','role-test-cash')) ->> 'id')::uuid;
  perform public.app_command('cancel_booking',jsonb_build_object('id',b_id,'reason','Cancel paid booking'));
  perform public.app_command('record_refund',jsonb_build_object('payment_id',payment_id,'amount_centavos',5000,
    'idempotency_key','role-test-refund','reason','Return eligible cash'));

  b_id := (public.app_command('create_booking',jsonb_build_object('kind','event','customer_id',customer_id,
    'event_id',event_id,'guests',1,'idempotency_key','role-test-event')) ->> 'id')::uuid;
  perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',b_id,
    'amount_centavos',10000,'idempotency_key','role-test-event-cash'));
  select t.code into strict ticket_code from public.tickets t where t.booking_id=b_id;
  perform public.app_command('check_in_ticket',jsonb_build_object('code',ticket_code,'event_id',event_id));
  execute 'reset role';
  if (select count(*) from public.audit_log l where l.actor_id=super_id and l.actor_role='super_admin'
        and l.entity_type='payments' and l.action='record_cash') <> 2
     or not exists(select 1 from public.audit_log l where l.actor_id=super_id and l.actor_role='super_admin'
        and l.entity_type='refunds' and l.action='record_refund')
     or not exists(select 1 from public.audit_log l where l.actor_id=super_id and l.actor_role='super_admin'
        and l.entity_type='tickets' and l.action='check_in' and l.details->'changed_fields' ? 'checked_in_at') then
    raise exception 'Payment, refund, or check-in audit snapshot missing';
  end if;
end
$test$;
rollback;
