-- Run as postgres on a dedicated test project. Everything rolls back.
begin;
do $$ begin
  if to_regprocedure('public.app_command(text,jsonb)') is null then
    raise exception 'Atomic command API must exist';
  end if;
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) then raise exception 'public table without RLS'; end if;
  if has_table_privilege('authenticated','public.bookings','UPDATE') or has_table_privilege('authenticated','public.payments','INSERT') or has_column_privilege('authenticated','public.profiles','role','UPDATE') or has_table_privilege('anon','public.tickets','SELECT') then raise exception 'sensitive direct privileges exposed'; end if;
  if has_function_privilege('authenticated','public.apply_provider_payment(jsonb)','EXECUTE') or has_function_privilege('authenticated','public.finalize_provider_checkout(jsonb)','EXECUTE') or has_function_privilege('authenticated','public.finalize_provider_refund(jsonb)','EXECUTE') then raise exception 'service RPC callable by customer'; end if;
end $$;
-- These synthetic identities never leave this transaction and cannot sign in.
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
 ('10000000-0000-4000-8000-000000000001','db-super-admin@example.invalid','{"role":"admin"}',false),
 ('10000000-0000-4000-8000-000000000002','db-staff@example.invalid','{}',false),
 ('10000000-0000-4000-8000-000000000003','db-customer@example.invalid','{}',false),
 ('10000000-0000-4000-8000-000000000004','db-customer2@example.invalid','{}',false),
 ('10000000-0000-4000-8000-000000000005','db-admin@example.invalid','{}',false);
do $$ begin
 if (select role from public.profiles where id='10000000-0000-4000-8000-000000000001')<>'customer' then raise exception 'signup metadata escalated role'; end if;
end $$;
update public.profiles set role='super_admin' where id='10000000-0000-4000-8000-000000000001';
update public.profiles set role='admin' where id='10000000-0000-4000-8000-000000000005';
update public.profiles set role='staff' where id='10000000-0000-4000-8000-000000000002';
insert into public.packages(id,title,unit_price_centavos,max_guests,published) values
 ('20000000-0000-4000-8000-000000000001','SQL test paid',10001,20,true),
 ('20000000-0000-4000-8000-000000000002','SQL test free',0,20,true);
insert into public.resources(id,label,capacity) values ('30000000-0000-4000-8000-000000000001','SQL test table',20);

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select public.app_command('upsert_event',jsonb_build_object('id','40000000-0000-4000-8000-000000000001','package_id','20000000-0000-4000-8000-000000000001','title','Paid SQL event','starts_at',now()+interval '10 days','ends_at',now()+interval '10 days 2 hours','capacity',2,'published',true));
select public.app_command('upsert_event',jsonb_build_object('id','40000000-0000-4000-8000-000000000002','package_id','20000000-0000-4000-8000-000000000002','title','Free SQL event','starts_at',now()+interval '11 days','ends_at',now()+interval '11 days 2 hours','capacity',1,'published',true));

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare x jsonb; y jsonb; failed boolean:=false; begin
 if (select count(*) from public.profiles)<>1 then raise exception 'customer profile isolation failed'; end if;
 begin update public.profiles set role='admin' where id=auth.uid(); exception when insufficient_privilege then failed:=true; end;
 if not failed then raise exception 'direct role mutation allowed'; end if;
 failed:=false; begin insert into public.packages(title,unit_price_centavos,max_guests) values('Forbidden',1,1); exception when insufficient_privilege then failed:=true; end;
 if not failed then raise exception 'customer catalog write allowed'; end if;
 failed:=false; begin perform public.app_command('update_user','{"id":"10000000-0000-4000-8000-000000000003","role":"admin","reason":"try"}'); exception when others then if sqlerrm like 'FORBIDDEN:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'customer role RPC allowed'; end if;
 x:=public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000001","guests":2,"idempotency_key":"sql-paid-001"}');
 y:=public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000001","guests":2,"idempotency_key":"sql-paid-001"}');
 if x->>'id'<>y->>'id' or (x->>'total_centavos')::int<>20002 then raise exception 'booking idempotency or price failed'; end if;
 if exists(select 1 from public.tickets where booking_id=(x->>'id')::uuid) then raise exception 'unpaid tickets issued'; end if;
 x:=public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000002","guests":1,"idempotency_key":"sql-free-001"}');
 if (select count(*) from public.tickets where booking_id=(x->>'id')::uuid)<>1 then raise exception 'free ticket missing'; end if;
 perform public.app_command('create_booking',jsonb_build_object('kind','table','resource_id','30000000-0000-4000-8000-000000000001','starts_at',now()+interval '12 days','guests',2,'idempotency_key','sql-table-001'));
 failed:=false; begin perform public.app_command('create_booking',jsonb_build_object('kind','table','resource_id','30000000-0000-4000-8000-000000000001','starts_at',now()+interval '12 days 1 hour','guests',2,'idempotency_key','sql-table-overlap')); exception when exclusion_violation then failed:=true; end;
 if not failed then raise exception 'resource double booking allowed'; end if;
 perform public.app_command('create_booking',jsonb_build_object('kind','table','resource_id','30000000-0000-4000-8000-000000000001','starts_at',now()+interval '12 days 2 hours','guests',2,'idempotency_key','sql-table-adjacent'));
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
do $$ declare failed boolean:=false; begin
 if exists(select 1 from public.bookings) then raise exception 'foreign booking leaked'; end if;
 if exists(select 1 from public.tickets) then raise exception 'foreign ticket leaked'; end if;
 begin perform public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000001","guests":1,"idempotency_key":"sql-oversell-001"}'); exception when others then if sqlerrm like 'CONFLICT:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'event oversold'; end if;
 failed:=false; begin perform public.app_read('accounting','{}'); exception when others then if sqlerrm like 'FORBIDDEN:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'customer accounting allowed'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare b uuid; p jsonb; failed boolean:=false; t public.tickets; begin
 select id into b from public.bookings where idempotency_key='sql-paid-001';
 p:=public.app_command('record_cash_payment',jsonb_build_object('booking_id',b,'amount_centavos',10001,'idempotency_key','sql-cash-partial'));
 if exists(select 1 from public.tickets where booking_id=b) then raise exception 'partial cash issued tickets'; end if;
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',b,'amount_centavos',10001,'idempotency_key','sql-cash-partial'));
 if (select count(*) from public.payments where booking_id=b)<>1 then raise exception 'duplicate cash receipt'; end if;
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',b,'amount_centavos',10001,'idempotency_key','sql-cash-final'));
 if (select count(*) from public.tickets where booking_id=b)<>2 then raise exception 'full cash tickets missing'; end if;
 select * into t from public.tickets where booking_id=b order by guest_number limit 1;
 perform public.app_command('check_in_ticket',jsonb_build_object('code',t.code,'event_id',t.event_id));
 begin perform public.app_command('check_in_ticket',jsonb_build_object('code',t.code,'event_id',t.event_id)); exception when others then if sqlerrm like 'CONFLICT:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'duplicate admission'; end if;
 select ticket_row.* into t from public.tickets ticket_row join public.bookings b2 on b2.id=ticket_row.booking_id where b2.idempotency_key='sql-free-001';
 perform public.app_command('check_in_ticket',jsonb_build_object('code',t.code,'event_id',t.event_id));
end $$;

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare b uuid; x jsonb; failed boolean:=false; begin
 select id into b from public.bookings where idempotency_key='sql-paid-001';
 x:=public.app_command('request_cancellation',jsonb_build_object('id',b,'reason','Please review my paid cancellation'));
 if x->>'cancellation_requested_at' is null then raise exception 'cancellation request not persisted'; end if;
 select id into b from public.bookings where idempotency_key='sql-free-001';
 begin perform public.app_command('update_booking',jsonb_build_object('id',b,'notes','change after admission')); exception when others then if sqlerrm like 'CONFLICT:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'used free ticket booking edited'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ declare b uuid; x jsonb; failed boolean:=false; begin
 if (select count(*) from public.profiles where role='admin' and active)=1 then
  begin perform public.app_command('update_user','{"id":"10000000-0000-4000-8000-000000000005","role":"staff","reason":"test last admin"}'); exception when others then if sqlerrm like 'CONFLICT:%' then failed:=true; else raise; end if; end;
  if not failed then raise exception 'last admin demotion allowed'; end if;
 end if;
 x:=public.app_read('accounting',jsonb_build_object('from',(now() at time zone 'Asia/Manila')::date,'to',(now() at time zone 'Asia/Manila')::date,'package_id','20000000-0000-4000-8000-000000000001'));
 if (x->'totals'->>'receipts_centavos')::bigint<>20002 then raise exception 'receipt accounting wrong: %',x; end if;
end $$;
reset role;
-- Make the cash cancellation fall on the next Manila calendar day.
update public.bookings set created_at=now()-interval '1 day' where idempotency_key='sql-paid-001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}',true);
do $$ declare b uuid; p uuid; x jsonb; begin
 select id into b from public.bookings where idempotency_key='sql-paid-001';
 x:=public.app_command('approve_cancellation',jsonb_build_object('id',b,'request_id',(select cancellation_request_id from public.bookings where id=b),'reason','Confirmed cancellation'));
 if x->>'cancelled_reason' is distinct from 'Confirmed cancellation' then raise exception 'completed cancellation reason missing'; end if;
 if x->>'cancellation_reason' is distinct from 'Please review my paid cancellation' then raise exception 'assistance reason overwritten'; end if;
 if (x->>'refund_percent')::int<>100 then raise exception 'next Manila day refund policy wrong'; end if;
 if exists(select 1 from public.tickets where booking_id=b and status<>'void') then raise exception 'cancelled ticket still valid'; end if;
 if exists(select 1 from public.refunds where booking_id=b) then raise exception 'cancellation fabricated refund'; end if;
 select id into p from public.payments where booking_id=b order by created_at limit 1;
 perform public.app_command('record_refund',jsonb_build_object('payment_id',p,'amount_centavos',5000,'reason','Cash returned to customer','idempotency_key','sql-refund-first'));
 perform public.app_command('record_refund',jsonb_build_object('payment_id',p,'amount_centavos',5000,'reason','Cash returned to customer','idempotency_key','sql-refund-first'));
 if (select count(*) from public.refunds where booking_id=b)<>1 then raise exception 'cash refund replay duplicated'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into public.expenses(package_id,category,description,amount_centavos,incurred_on) values ('20000000-0000-4000-8000-000000000001','SQL verification','Real transaction fixture rolled back',3210,(now() at time zone 'Asia/Manila')::date);
do $$ declare x jsonb; begin
 x:=public.app_read('accounting',jsonb_build_object('from',(now() at time zone 'Asia/Manila')::date,'to',(now() at time zone 'Asia/Manila')::date,'package_id','20000000-0000-4000-8000-000000000001'));
 if (x->'totals'->>'net_centavos')::bigint<>11792 then raise exception 'refund/expense accounting wrong: %',x; end if;
end $$;
-- A new one-seat event exercises online attempts and a late successful webhook.
select public.app_command('upsert_event',jsonb_build_object('id','40000000-0000-4000-8000-000000000003','package_id','20000000-0000-4000-8000-000000000001','title','Late SQL event','starts_at',now()+interval '13 days','ends_at',now()+interval '13 days 2 hours','capacity',1,'published',true));
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
do $$ declare b jsonb; p jsonb; failed boolean:=false; begin
 b:=public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000003","guests":1,"idempotency_key":"sql-online-booking"}');
 p:=public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',b->>'id','idempotency_key','sql-online-attempt'));
 begin perform public.app_command('finish_checkout_attempt',jsonb_build_object('payment_id',p->>'id','provider_checkout_id','cs_forged','checkout_url','https://phishing.example/')); exception when others then if sqlerrm like 'FORBIDDEN:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'customer forged checkout finalization'; end if;
end $$;
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ declare p public.payments; failed boolean:=false; begin
 -- Represent a pre-cutover PayMongo attempt; new attempts now use Xendit.
 update public.payments set method='paymongo' where idempotency_key='sql-online-attempt';
 select * into p from public.payments where idempotency_key='sql-online-attempt';
 begin perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p.id,'booking_id',p.booking_id,'provider_checkout_id','cs_sql_late','checkout_url','https://phishing.example/')); exception when others then if sqlerrm like 'INVALID:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'checkout redirect host accepted'; end if;
 perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p.id,'booking_id',p.booking_id,'provider_checkout_id','cs_sql_late','checkout_url','https://checkout.paymongo.com/sql-test'));
end $$;
reset role;
update public.bookings set hold_expires_at=now()-interval '1 second' where idempotency_key='sql-online-booking';
set local role anon;
do $$ declare x jsonb; begin
 x:=public.availability('{"event_id":"40000000-0000-4000-8000-000000000003"}');
 if (x->'events'->0->>'available_guests')::int<>1 then raise exception 'public availability stale hold not released'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}',true);
select public.app_command('create_booking','{"kind":"event","event_id":"40000000-0000-4000-8000-000000000003","guests":1,"idempotency_key":"sql-replacement-booking"}');
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}',true);
do $$ declare b uuid; begin
 select id into b from public.bookings where idempotency_key='sql-replacement-booking';
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',b,'amount_centavos',10001,'idempotency_key','sql-replacement-cash'));
end $$;
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ declare x jsonb; y jsonb; b uuid; payload jsonb; failed boolean:=false; p uuid; begin
 select booking_id into b from public.payments where provider_checkout_id='cs_sql_late';
 payload:=jsonb_build_object('booking_id',b,'provider_event_id','evt_sql_late','provider_checkout_id','cs_sql_late','provider_payment_id','pay_sql_late','amount_centavos',10001,'currency','PHP');
 begin perform public.apply_provider_payment(payload||'{"booking_id":"99999999-0000-4000-8000-000000000001"}'); exception when others then if sqlerrm like 'INVALID:%' then failed:=true; else raise; end if; end;
 if not failed then raise exception 'provider booking mismatch accepted'; end if;
 x:=public.apply_provider_payment(payload);
 y:=public.apply_provider_payment(payload);
 if x->>'id'<>y->>'id' or (x->>'reconciliation_required')::boolean is not true then raise exception 'late payment reconciliation/replay failed'; end if;
 b:=(x->>'booking_id')::uuid;
 if exists(select 1 from public.tickets where booking_id=b) then raise exception 'late overselling payment issued ticket'; end if;
 if (select count(*) from public.payments where provider_payment_id='pay_sql_late')<>1 then raise exception 'provider replay duplicate'; end if;
 p:=(x->>'id')::uuid;
 update public.bookings set refund_requires_review=true where id=b;
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',p,'amount_centavos',10001,'reason','Admin reconciliation refund verified externally','idempotency_key','sql-provider-refund','provider_refund_id','ref_sql_late','actor_id','10000000-0000-4000-8000-000000000001'));
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',p,'amount_centavos',10001,'reason','Admin reconciliation refund verified externally','idempotency_key','sql-provider-refund','provider_refund_id','ref_sql_late','actor_id','10000000-0000-4000-8000-000000000001'));
 if (select count(*) from public.refunds where provider_refund_id='ref_sql_late')<>1 then raise exception 'provider refund replay duplicate'; end if;
 if (select refund_requires_review from public.bookings where id=b) then raise exception 'admin refund did not resolve review flag'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$ declare x jsonb; begin
 x:=public.app_read('accounting',jsonb_build_object('from',(now() at time zone 'Asia/Manila')::date,'to',(now() at time zone 'Asia/Manila')::date,'package_id','20000000-0000-4000-8000-000000000001'));
 if (x->'totals'->>'net_centavos')::bigint<>21793 or (x->'totals'->>'reconciliation_centavos')::bigint<>0 then raise exception 'reconciliation refund polluted package revenue: %',x->'totals'; end if;
end $$;
reset role;
select 'database integration checks passed' as result;
rollback;
