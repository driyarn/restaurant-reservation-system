-- Disposable database only. All synthetic identities and financial fixtures roll back.
begin;
do $test$
declare c uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); bid uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); v text;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into auth.users(id,email,raw_user_meta_data) values(c,'delete-test@example.invalid','{"display_name":"Personal Name"}'),(op,'delete-operator@example.invalid','{}');
 update public.profiles set phone='09123456789' where id=c;
 update public.profiles set role='staff' where id=op;
 insert into public.resources(id,label,capacity) values(room,'Deletion fixture',5);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,notes,cancellation_reason,cancelled_reason)
 values(bid,c,c,'customer','table',room,now()-interval '3 days',now()-interval '2 days',2,'pending','Table',1000,1000,'delete-fixture','Personal note','Personal request','Personal cancellation');
 -- Missing guard must fail this test even while the old restrictive FK remains.
 begin perform public.check_customer_deletion(c); raise exception 'TEST: active booking allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.bookings set status='confirmed' where id=bid;
 begin delete from auth.users where id=c; raise exception 'TEST: confirmed booking allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.bookings set status='completed' where id=bid;
 begin delete from auth.users where id=c; raise exception 'TEST: unpaid history allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 insert into public.payments(id,booking_id,amount_centavos,method,status,idempotency_key,created_by) values(pay,bid,1000,'xendit','pending','delete-payment',c);
 begin delete from auth.users where id=c; raise exception 'TEST: pending payment allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.payments set status='paid',reconciliation_required=true where id=pay;
 begin delete from auth.users where id=c; raise exception 'TEST: reconciliation allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.payments set reconciliation_required=false where id=pay;
 update public.bookings set status='cancelled',refund_percent=50 where id=bid;
 begin delete from auth.users where id=c; raise exception 'TEST: refund due allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,bid,500,'xendit','Personal refund reason','delete-refund',op);
 update public.bookings set refund_requires_review=true where id=bid;
 begin delete from auth.users where id=c; raise exception 'TEST: refund review allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.bookings set refund_requires_review=false where id=bid;
 insert into public.cancellation_requests(booking_id,requested_by,request_reason) values(bid,c,'Pending personal request');
 begin delete from auth.users where id=c; raise exception 'TEST: pending cancellation allowed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.cancellation_requests set status='resolved',decided_at=now(),decision_reason='Personal decision' where booking_id=bid;
 insert into public.cancellation_requests(booking_id,requested_by,request_reason,status,decided_at,decision_reason) values(bid,c,'Personal request','resolved',now(),'Personal decision');
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(op,'cancel_booking','bookings',bid,'{"reason":"Personal audit reason","refund_percent":50,"changed_fields":{"notes":"Personal nested note"}}');
 begin delete from auth.users where id=op; raise exception 'TEST: operational identity allowed';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 -- A later failure in Auth's transaction must restore all anonymized state.
 begin delete from auth.users where id=c; raise exception 'rollback sentinel';
 exception when others then if sqlerrm<>'rollback sentinel' then raise; end if; end;
 if not exists(select 1 from auth.users where id=c) or not exists(select 1 from public.profiles where id=c and active and phone='09123456789') then raise exception 'Auth failure did not restore identity'; end if;
 delete from auth.users where id=c;
 if exists(select 1 from auth.users where id=c) or not exists(select 1 from public.profiles where id=c and not active and display_name='Deleted customer' and phone='' and deleted_at is not null) then raise exception 'Identity was not anonymized'; end if;
 -- A direct profile update that waited behind Auth deletion must not restore
 -- personal fields, even if its original RLS snapshot authorized the old row.
 execute 'set local role service_role';
 begin update public.profiles set display_name='Restored personal name',phone='09123456789',active=true where id=c;
  raise exception 'TEST: deleted profile was mutable';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 execute 'reset role';
 if not exists(select 1 from public.payments where id=pay and amount_centavos=1000) or not exists(select 1 from public.refunds where payment_id=pay and amount_centavos=500) then raise exception 'Financial history lost'; end if;
 if exists(select 1 from public.bookings where id=bid and (notes<>'' or cancellation_reason is not null or cancelled_reason is not null)) or exists(select 1 from public.refunds where payment_id=pay and reason<>'Account deleted') then raise exception 'Personal history retained'; end if;
 if exists(select 1 from public.audit_log where entity_id=bid and details::text like '%Personal%') then raise exception 'Audit personal text retained'; end if;
 if not exists(select 1 from public.audit_log where entity_id=bid and details->>'refund_percent'='50') then raise exception 'Audit policy lost'; end if;
 if exists(select 1 from public.cancellation_requests where booking_id=bid and (request_reason<>'Account deleted' or decision_reason<>'Account deleted')) then raise exception 'Cancellation personal text retained'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.profiles where id=c) or exists(select 1 from public.bookings where id=bid) or exists(select 1 from public.payments where id=pay) or exists(select 1 from public.cancellation_requests where booking_id=bid) then raise exception 'Stale JWT can read private history'; end if;
 begin perform public.app_command('create_booking','{}'); raise exception 'TEST: stale JWT can mutate'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 execute 'reset role';
 if has_function_privilege('authenticated','public.check_customer_deletion(uuid)','EXECUTE') or has_function_privilege('anon','public.check_customer_deletion(uuid)','EXECUTE') or has_function_privilege('authenticated','private.check_customer_deletion(uuid)','EXECUTE') or has_function_privilege('authenticated','private.delete_customer_identity()','EXECUTE') then raise exception 'Client preflight privilege leaked'; end if;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 update public.profiles set role='customer' where id=op;
 execute 'set local role service_role';
 perform public.check_customer_deletion(op);
 execute 'reset role';
end $test$;
rollback;
