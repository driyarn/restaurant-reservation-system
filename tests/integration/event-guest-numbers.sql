-- Run on a development database. The fixtures and mutations all roll back.
begin;
do $test$
declare
  first_customer uuid := gen_random_uuid();
  second_customer uuid := gen_random_uuid();
  package_id uuid := gen_random_uuid();
  first_event uuid := gen_random_uuid();
  second_event uuid := gen_random_uuid();
  first_booking uuid;
  second_booking uuid;
  next_booking uuid;
  separate_booking uuid;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (first_customer,first_customer || '@example.invalid','{}',false),
    (second_customer,second_customer || '@example.invalid','{}',false);
  insert into public.packages(id,title,unit_price_centavos,max_guests,published)
    values(package_id,'Guest number test package',0,20,true);
  insert into public.events(id,package_id,title,starts_at,ends_at,capacity,published) values
    (first_event,package_id,'Guest number test event',now()+interval '1 day',now()+interval '25 hours',20,true),
    (second_event,package_id,'Separate guest number test event',now()+interval '2 days',now()+interval '49 hours',20,true);

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',first_customer,'role','authenticated')::text,true);
  first_booking := (public.app_command('create_booking',jsonb_build_object(
    'kind','event','event_id',first_event,'guests',10,'idempotency_key','guest-numbers-first'))->>'id')::uuid;
  if (select array_agg(guest_number order by guest_number) from public.tickets where booking_id=first_booking)
      is distinct from array(select generate_series(1,10)) then
    raise exception 'First booking did not receive guest numbers 1 through 10';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',second_customer,'role','authenticated')::text,true);
  second_booking := (public.app_command('create_booking',jsonb_build_object(
    'kind','event','event_id',first_event,'guests',5,'idempotency_key','guest-numbers-second'))->>'id')::uuid;
  if (select array_agg(guest_number order by guest_number) from public.tickets where booking_id=second_booking)
      is distinct from array(select generate_series(11,15)) then
    raise exception 'Second booking did not receive guest numbers 11 through 15';
  end if;
  perform public.app_command('cancel_booking',jsonb_build_object('id',second_booking,'reason','Guest number test'));
  next_booking := (public.app_command('create_booking',jsonb_build_object(
    'kind','event','event_id',first_event,'guests',1,'idempotency_key','guest-numbers-next'))->>'id')::uuid;
  if (select guest_number from public.tickets where booking_id=next_booking) is distinct from 16 then
    raise exception 'A voided number was reused';
  end if;
  perform public.app_command('update_booking',jsonb_build_object('id',next_booking,'notes','Guest number test edit'));
  if (select guest_number from public.tickets where booking_id=next_booking) is distinct from 17 then
    raise exception 'A replaced ticket number was reused';
  end if;
  separate_booking := (public.app_command('create_booking',jsonb_build_object(
    'kind','event','event_id',second_event,'guests',1,'idempotency_key','guest-numbers-separate'))->>'id')::uuid;
  if (select guest_number from public.tickets where booking_id=separate_booking) is distinct from 1 then
    raise exception 'A separate event did not start at 1';
  end if;

  execute 'reset role';
  perform private.issue_tickets(first_booking);
  if (select count(*) from public.tickets where event_id=first_event) <> 16 then
    raise exception 'Retrying issuance added tickets';
  end if;
end;
$test$;
rollback;
select 'event guest numbering verified' as result;
