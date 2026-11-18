begin;
do $test$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); req jsonb; again jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(c,'refund-c@example.invalid',now()),(a,'refund-a@example.invalid',now()),(s,'refund-s@example.invalid',now()),(other_id,'refund-other@example.invalid',now());
 update public.profiles set role='admin' where id=a;
 update public.profiles set role='staff' where id=s;
 insert into public.resources(id,label,capacity) values(room,'Refund room',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key)
 values(b,c,c,'customer','table',room,now()+interval '2 days',now()+interval '2 days 2 hours',2,'confirmed','Refund table',1000,1000,'refund-fixture');
 insert into public.payments(id,booking_id,amount_centavos,method,status,idempotency_key,created_by) values(pay,b,1000,'cash','paid','refund-payment',a);
 insert into public.occupancy(resource_id,booking_id,starts_at,ends_at) select room,b,starts_at,ends_at from public.bookings where id=b;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Changed plans'));
 if not exists(select 1 from public.bookings where id=b and status='cancelled' and refund_percent=50) or exists(select 1 from public.occupancy where booking_id=b) then raise exception 'Cancellation must release occupancy and retain policy'; end if;
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Please return eligible amount'));
 again:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Retry request'));
 if req->>'id' is distinct from again->>'id' then raise exception 'Duplicate request'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 begin perform public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Reviewed','amount_centavos',500)); raise exception 'TEST: Staff approved'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 begin perform public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Reviewed','amount_centavos',501)); raise exception 'TEST: Policy cap bypassed'; exception when others then if sqlerrm not like 'INVALID:%' then raise; end if; end;
 req:=public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Reviewed','amount_centavos',500));
 if req->>'status'<>'approved' or exists(select 1 from public.refunds where booking_id=b) then raise exception 'Approval returned money'; end if;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,b,200,'cash','Confirmed return','refund-first',a);
 if not exists(select 1 from public.refund_requests where id=(req->>'id')::uuid and status='approved') then raise exception 'Partial return fulfilled request'; end if;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,b,300,'cash','Confirmed return','refund-second',a);
 if not exists(select 1 from public.refund_requests where id=(req->>'id')::uuid and status='fulfilled' and fulfilled_at is not null) then raise exception 'Confirmed refunds did not fulfill request'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 begin perform public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Request again')); raise exception 'TEST: Exhausted cap bypassed'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
end $test$;

-- Auth, assistance history, time boundary, and uncertain/late payment paths.
do $test$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); req jsonb; p jsonb; result jsonb; pkg uuid:=gen_random_uuid(); event_id uuid:=gen_random_uuid(); eb uuid:=gen_random_uuid(); same_day timestamptz:=(date_trunc('day',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila')+interval '1 day'-interval '1 microsecond';
begin
 insert into auth.users(id,email,email_confirmed_at) values(c,'boundary-c@example.invalid',now()),(a,'boundary-a@example.invalid',now()),(s,'boundary-s@example.invalid',now()),(stranger,'boundary-other@example.invalid',now());
 update public.profiles set role='super_admin' where id=a;
 update public.profiles set role='staff' where id=s;
 insert into public.resources(id,label,capacity) values(room,'Boundary room',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,package_title,unit_price_centavos,total_centavos,idempotency_key)
 values(b,c,c,'customer','table',room,now()+interval '7 days',now()+interval '7 days 2 hours',2,'Boundary table',1000,1000,'boundary-fixture');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',stranger,'role','authenticated')::text,true);
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Wrong owner')); raise exception 'TEST: Stranger cancellation'; exception when others then if sqlerrm not like 'NOT_FOUND:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Staff direct')); raise exception 'TEST: Staff direct cancellation'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 perform public.app_command('request_cancellation',jsonb_build_object('id',b,'reason','Staff assistance'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 p:=public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',b,'idempotency_key','uncertain-refund-checkout'));
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',b,'provider_checkout_id','ps-cancel-fixture','checkout_url','https://xen.to/cancel-fixture'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Customer direct cancellation'));
 if not exists(select 1 from public.cancellation_requests where booking_id=b and status='resolved' and outcome='superseded_by_customer_cancellation') or exists(select 1 from public.bookings where id=b and cancellation_request_id is not null) then raise exception 'Open cancellation assistance not superseded'; end if;
 if not exists(select 1 from public.payments where id=(p->>'id')::uuid and status='pending' and provider_checkout_id='ps-cancel-fixture') then raise exception 'Cancellation erased pending provider attempt'; end if;
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Repeat')); raise exception 'TEST: Cancelled twice'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 result:=public.apply_provider_payment(jsonb_build_object('booking_id',b,'provider_event_id','evt-cancel-fixture','provider_checkout_id','ps-cancel-fixture','provider_payment_id','py-cancel-fixture','amount_centavos',1000,'currency','PHP'));
 if not exists(select 1 from public.bookings where id=b and status='cancelled' and reconciliation_required) or not exists(select 1 from public.payments where provider_payment_id='py-cancel-fixture' and status='paid' and reconciliation_required) then raise exception 'Late money lost reconciliation'; end if;
 update public.bookings set refund_percent=0 where id=b;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Return late money'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Return reconciliation money','amount_centavos',1000));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',stranger,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.refund_requests where booking_id=b) then raise exception 'Stranger read refund history'; end if;
 begin perform public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Wrong owner')); raise exception 'TEST: Stranger request'; exception when others then if sqlerrm not like 'NOT_FOUND:%' then raise; end if; end;
 execute 'reset role';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if (select count(*) from public.refund_requests where booking_id=b)<>1 then raise exception 'Owner cannot read history'; end if;
 begin update public.refund_requests set status='declined' where booking_id=b; raise exception 'TEST: Direct write'; exception when insufficient_privilege then null; end;
 execute 'reset role';
 update public.profiles set active=false where id=c;
 execute 'set local role authenticated';
 if exists(select 1 from public.refund_requests where booking_id=b) then raise exception 'Inactive JWT read history'; end if;
 begin perform public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Inactive retry')); raise exception 'TEST: Inactive request'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 execute 'reset role';
 update public.profiles set active=true where id=c;
 update auth.users set email_confirmed_at=null where id=c;
 begin perform public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Unverified retry')); raise exception 'TEST: Unverified request'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 update auth.users set email_confirmed_at=now() where id=c;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',result->>'id','actor_id',a,'amount_centavos',1000,'reason','Confirmed late money return','provider_refund_id','refund-cancel-fixture','idempotency_key','refund-cancel-fixture'));
 if not exists(select 1 from public.refund_requests where id=(req->>'id')::uuid and status='fulfilled') or exists(select 1 from public.bookings where id=b and reconciliation_required) then raise exception 'Verified provider return did not fulfill or clear reconciliation'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 -- Scheduled-start boundary and completed history, on an unpaid booking.
 b:=gen_random_uuid();
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,package_title,unit_price_centavos,total_centavos,idempotency_key)
 values(b,c,c,'customer','table',room,now(),now()+interval '2 hours',2,'Started table',1000,1000,'started-fixture');
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','At start')); raise exception 'TEST: At-start cancellation'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 update public.bookings set status='completed' where id=b;
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',b,'reason','Completed')); raise exception 'TEST: Completed cancellation'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 -- Event cancellation voids existing tickets and uses same-day policy first.
 insert into public.packages(id,title,unit_price_centavos,max_guests) values(pkg,'Event fixture',1000,4);
 insert into public.events(id,package_id,title,starts_at,ends_at,capacity) values(event_id,pkg,'Event fixture',same_day,same_day+interval '2 hours',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,package_id,event_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,created_at)
 values(eb,c,c,'customer','event',pkg,event_id,same_day,same_day+interval '2 hours',1,'confirmed','Event fixture',1000,1000,'event-cancel-fixture',now()-interval '1 day');
 insert into public.tickets(booking_id,event_id,guest_number) values(eb,event_id,1);
 result:=public.app_command('cancel_booking',jsonb_build_object('id',eb,'reason','Cancel event'));
 if result->>'refund_percent'<>'0' or exists(select 1 from public.tickets where booking_id=eb and status<>'void') then raise exception 'Event tickets or policy precedence incorrect'; end if;
end $test$;

-- Existing refunds cannot fulfill a new approval; open requests gate deletion,
-- and fulfilled/declined history is anonymized in the Auth delete transaction.
do $test$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); req jsonb; claim uuid;
begin
 insert into auth.users(id,email,email_confirmed_at) values(c,'baseline-c@example.invalid',now()),(a,'baseline-a@example.invalid',now());
 update public.profiles set role='admin' where id=a;
 insert into public.resources(id,label,capacity) values(room,'Baseline room',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,refund_percent)
 values(b,c,c,'customer','table',room,now()+interval '7 days',now()+interval '7 days 2 hours',2,'cancelled','Baseline table',1000,1000,'baseline-fixture',null);
 insert into public.payments(id,booking_id,amount_centavos,method,status,idempotency_key,created_by) values(pay,b,1000,'cash','paid','baseline-payment',a);
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,b,200,'cash','Earlier refund','baseline-earlier',a);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Personal request reason'));
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 begin perform public.request_customer_deletion(c); raise exception 'TEST: Pending request deletion'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 req:=public.refund_request_command('decline_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Personal decision reason'));
 perform public.refund_request_command('decline_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Retry declined'));
 begin perform public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Conflicting decision','amount_centavos',100)); raise exception 'TEST: Changed decision'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Personal second reason'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 req:=public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Personal approved reason','amount_centavos',300));
 if (req->>'baseline_refunded_centavos')::bigint<>200 then raise exception 'Approval baseline missing'; end if;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 begin perform public.request_customer_deletion(c); raise exception 'TEST: Approved request deletion'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,b,100,'cash','After approval','baseline-partial',a);
 if exists(select 1 from public.refund_requests where id=(req->>'id')::uuid and status='fulfilled') then raise exception 'Earlier refunds counted toward new approval'; end if;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,idempotency_key,created_by) values(pay,b,200,'cash','After approval','baseline-complete',a);
 if not exists(select 1 from public.refund_requests where id=(req->>'id')::uuid and status='fulfilled') then raise exception 'Baseline fulfillment failed'; end if;
 perform public.request_customer_deletion(c);
 update public.profiles set delete_after=now() where id=c;
 select claim_id into claim from public.claim_account_deletions(100) where id=c;
 if claim is null then raise exception 'Lifecycle claim missing'; end if;
 delete from auth.users where id=c;
 if exists(select 1 from public.refund_requests where booking_id=b and (request_reason<>'Account deleted' or decision_reason<>'Account deleted')) then raise exception 'Refund request PII retained'; end if;
 if (select count(*) from public.refund_requests where booking_id=b)<>2 then raise exception 'Refund request history lost'; end if;
 if exists(select 1 from public.audit_log where entity_type='refund_requests' and entity_id in(select id from public.refund_requests where booking_id=b) and details::text like '%Personal%') then raise exception 'Refund request audit PII retained'; end if;
end $test$;

do $test$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); req jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(c,'decline-c@example.invalid',now()),(a,'decline-a@example.invalid',now());
 update public.profiles set role='admin' where id=a;
 insert into public.resources(id,label,capacity) values(room,'Decline room',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,refund_requires_review)
 values(b,c,c,'customer','table',room,now()+interval '7 days',now()+interval '7 days 2 hours',2,'cancelled','Decline table',1000,1000,'decline-fixture',true);
 insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,created_by) values(b,1000,'cash','paid','decline-payment',a);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Review requested'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.refund_request_command('decline_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Review complete, no discretionary refund'));
 if exists(select 1 from public.bookings where id=b and refund_requires_review) then raise exception 'Declined manual review still blocks account deletion'; end if;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.request_customer_deletion(c);
 perform public.restore_customer_account(c);
 update public.bookings set refund_percent=50 where id=b;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Known entitlement'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 perform public.refund_request_command('decline_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Request declined, policy preserved'));
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 begin perform public.request_customer_deletion(c); raise exception 'TEST: Known policy entitlement erased'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
end $test$;
rollback;
