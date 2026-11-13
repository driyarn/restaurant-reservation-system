-- Dedicated development database only; all fixtures and effects roll back.
begin;
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
 ('11000000-0000-4000-8000-000000000001','review-admin@example.invalid','{}',false),
 ('11000000-0000-4000-8000-000000000002','review-staff@example.invalid','{}',false),
 ('11000000-0000-4000-8000-000000000003','review-customer@example.invalid','{}',false),
 ('11000000-0000-4000-8000-000000000004','review-super-admin@example.invalid','{}',false);
update public.profiles set role='admin' where id='11000000-0000-4000-8000-000000000001';
update public.profiles set role='staff' where id='11000000-0000-4000-8000-000000000002';
update public.profiles set role='super_admin' where id='11000000-0000-4000-8000-000000000004';
insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published) values ('21000000-0000-4000-8000-000000000001','Review package',10001,1,10,true);
insert into public.resources(id,label,capacity) values ('31000000-0000-4000-8000-000000000001','Review room',10);
insert into public.events(id,package_id,title,starts_at,ends_at,capacity,published) values ('41000000-0000-4000-8000-000000000001','21000000-0000-4000-8000-000000000001','Review event',now()+interval '20 days',now()+interval '20 days 2 hours',10,true);
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select public.app_command('create_booking','{"kind":"event","event_id":"41000000-0000-4000-8000-000000000001","guests":1,"idempotency_key":"review-extra-booking"}');
do $$ declare b uuid; begin
 select id into b from public.bookings where idempotency_key='review-extra-booking';
 perform public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',b,'idempotency_key','review-extra-checkout'));
end $$;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$ declare p public.payments; payload jsonb; extra jsonb; begin
 select * into p from public.payments where idempotency_key='review-extra-checkout';
 perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p.id,'booking_id',p.booking_id,'provider_checkout_id','cs_review_extra','checkout_url','https://xen.to/review'));
 payload:=jsonb_build_object('booking_id',p.booking_id,'provider_checkout_id','cs_review_extra','provider_event_id','evt_review_first','provider_payment_id','pay_review_first','amount_centavos',10001,'currency','PHP');
 perform public.apply_provider_payment(payload);
 extra:=public.apply_provider_payment(payload||'{"provider_event_id":"evt_review_extra","provider_payment_id":"pay_review_extra"}');
 if (select reconciliation_required from public.bookings where id=p.booking_id) then raise exception 'extra receipt must not block legitimate booking tickets'; end if;
 if (select count(*) from public.tickets where booking_id=p.booking_id and status='valid')<>1 then raise exception 'legitimate ticket lost'; end if;
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',extra->>'id','amount_centavos',10001,'reason','Return accidental excess receipt','idempotency_key','review-return-extra','provider_refund_id','ref_review_extra','actor_id','11000000-0000-4000-8000-000000000001'));
 if (select status from public.bookings where id=p.booking_id)<>'confirmed' then raise exception 'extra refund cancelled legitimate booking'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
set local role authenticated;
do $$
declare
  activity jsonb := public.app_read('audit', '{"module":"refunds","role":"admin","q":"record refund"}');
begin
  if activity->>'total' is distinct from '1'
    or activity#>>'{rows,0,actor_id}' is distinct from '11000000-0000-4000-8000-000000000001'
    or activity#>>'{rows,0,actor_role}' is distinct from 'admin' then
    raise exception 'Provider refund missing the validated Admin in the scoped audit log';
  end if;
end $$;
reset role;
-- A customer's first request controls the policy even when staff process later.
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select public.app_command('create_booking','{"kind":"event","event_id":"41000000-0000-4000-8000-000000000001","guests":1,"idempotency_key":"review-cancel-booking"}');
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare b uuid; begin
 select id into b from public.bookings where idempotency_key='review-cancel-booking';
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',b,'amount_centavos',10001,'idempotency_key','review-cancel-cash'));
end $$;
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select public.app_command('request_cancellation',jsonb_build_object('id',(select id from public.bookings where idempotency_key='review-cancel-booking'),'reason','First request'));
update public.bookings set created_at=now()-interval '2 days',cancellation_requested_at=now()-interval '1 day' where idempotency_key='review-cancel-booking';
update public.cancellation_requests set requested_at=now()-interval '1 day' where booking_id=(select id from public.bookings where idempotency_key='review-cancel-booking');
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare b public.bookings; x jsonb; begin
 select * into b from public.bookings where idempotency_key='review-cancel-booking';
 x:=public.app_command('request_cancellation',jsonb_build_object('id',b.id,'reason','Repeated request'));
 if (x->>'cancellation_requested_at')::timestamptz is distinct from b.cancellation_requested_at then raise exception 'repeated request changed original policy timestamp'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ declare b uuid; x jsonb; begin
 select id into b from public.bookings where idempotency_key='review-cancel-booking';
 x:=public.app_command('approve_cancellation',jsonb_build_object('id',b,'request_id',(select cancellation_request_id from public.bookings where id=b),'reason','Administrator honors first request'));
 if (x->>'refund_percent')::int<>100 then raise exception 'staff delay changed next-day entitlement'; end if;
end $$;
-- Completion must not strand an unpaid package debt.
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
select public.app_command('create_booking',jsonb_build_object('kind','package','package_id','21000000-0000-4000-8000-000000000001','resource_id','31000000-0000-4000-8000-000000000001','starts_at',now()+interval '30 days','guests',1,'idempotency_key','review-unpaid-package'));
select set_config('request.jwt.claims','{"sub":"11000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare b uuid; begin
 select id into b from public.bookings where idempotency_key='review-unpaid-package';
 perform public.app_command('confirm_booking',jsonb_build_object('id',b));
end $$;
update public.bookings set starts_at=now()-interval '1 hour',ends_at=now()+interval '1 hour' where idempotency_key='review-unpaid-package';
do $$ declare b uuid; failed boolean:=false; begin
 select id into b from public.bookings where idempotency_key='review-unpaid-package';
 begin perform public.app_command('complete_booking',jsonb_build_object('id',b)); exception when others then if sqlerrm like 'CONFLICT:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'completion stranded an unpaid package debt'; end if;
end $$;
select 'review regressions passed' as result;
rollback;
