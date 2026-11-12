begin;
do $test$
declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); sa uuid:=gen_random_uuid(); room uuid:=gen_random_uuid();
 b jsonb; bid uuid; req uuid; old_req uuid; result jsonb; stamp timestamptz; bad jsonb; pkg uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); paid jsonb;
 other_customer uuid:=gen_random_uuid(); other_booking uuid; other_request uuid; actor uuid;
begin
 insert into auth.users(id,email) values(c,c||'@example.invalid'),(s,s||'@example.invalid'),(a,a||'@example.invalid'),(sa,sa||'@example.invalid'),(other_customer,other_customer||'@example.invalid');
 update public.profiles set role='staff' where id=s;
 update public.profiles set role='admin' where id=a;
 update public.profiles set role='super_admin' where id=sa;
 insert into public.resources(id,label,capacity) values(room,'Cancellation test',8);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',now()+interval '7 days','guests',2,'idempotency_key','approval-table'));
 bid:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 begin
  perform public.app_command('cancel_booking',jsonb_build_object('id',bid,'reason','Staff direct cancellation'));
  raise exception 'TEST: Staff directly cancelled';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Customer called the restaurant'));
 req:=(b->>'cancellation_request_id')::uuid;
 if req is null or b->>'status'<>'pending' or not exists(select 1 from public.occupancy where booking_id=bid) then raise exception 'Request must retain occupancy and booking state'; end if;
 stamp:=(b->>'hold_expires_at')::timestamptz;
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Duplicate request'));
 if (b->>'cancellation_request_id')::uuid<>req or (b->>'hold_expires_at')::timestamptz<>stamp then raise exception 'Request retry changed request or hold'; end if;
 begin
  perform public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Staff approval'));
  raise exception 'TEST: Staff approved';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 update public.cancellation_requests set requested_at=now()-interval '2 days' where id=req;
 update public.bookings set cancellation_requested_at=now()-interval '2 days' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 result:=public.app_command('decline_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Customer confirmed attendance'));
 if result->>'status'<>'pending' or result->>'cancellation_request_id' is not null then raise exception 'Decline changed booking state or left open request'; end if;
 if (public.app_read('summary','{"kind":"table"}')->>'pending_cancellations')::integer<>0 then raise exception 'Declined request still counted'; end if;
 old_req:=req;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',bid,'amount_centavos',50000,'idempotency_key','approval-paid'));
 -- Customer paid assistance uses the same queue.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Paid customer assistance'));
 req:=(b->>'cancellation_request_id')::uuid;
 if req=old_req then raise exception 'Declined request was reused'; end if;
 if (b->>'cancellation_requested_at')::timestamptz<>(select requested_at from public.cancellation_requests where id=req) or (b->>'cancellation_requested_at')::timestamptz= (select requested_at from public.cancellation_requests where id=old_req) then raise exception 'Fresh request reused declined timestamp'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 result:=public.app_command('decline_cancellation',jsonb_build_object('id',bid,'request_id',old_req,'reason','Old decline retry'));
 if (result->>'cancellation_request_id')::uuid<>req or result->>'cancellation_requested_at'<>b->>'cancellation_requested_at' then raise exception 'Old decision overwrote new open request'; end if;
 begin perform public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',old_req,'reason','Opposite decision'));raise exception 'TEST: opposite old decision accepted';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 -- Model submission before Manila midnight, approval after midnight. Existing
 -- policy gives 100% on day after creation at four days before the event;
 -- using the later decision date would incorrectly give 50% at three days.
 stamp:=((now() at time zone 'Asia/Manila')::date-1+time '23:59') at time zone 'Asia/Manila';
 update public.cancellation_requests set requested_at=stamp where id=req;
 update public.bookings set created_at=stamp-interval '1 day',starts_at=stamp+interval '4 days',ends_at=stamp+interval '4 days 2 hours' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Approved by administrator'));
 if b->>'status'<>'cancelled' or (b->>'refund_percent')::integer<>100 or exists(select 1 from public.occupancy where booking_id=bid) then raise exception 'Approval must cancel once and preserve request-date refund policy'; end if;
 result:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Retry must not replace reason'));
 if (select decision_reason from public.cancellation_requests where id=req)<>'Approved by administrator' or (select request_reason from public.cancellation_requests where id=req)<>'Paid customer assistance' then raise exception 'Request/decision reasons overwritten'; end if;
 if (select count(*) from public.audit_log where action='approve_cancellation' and entity_id=bid)<>1 then raise exception 'Duplicate approval audit'; end if;
 if (public.app_read('summary','{"kind":"table"}')->>'pending_cancellations')::integer<>0 then raise exception 'Approved history still counted'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',now()+interval '9 days','guests',2,'idempotency_key','expiry-request'));
 bid:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Pending unpaid hold'));
 req:=(b->>'cancellation_request_id')::uuid;
 update public.bookings set hold_expires_at=now()-interval '1 second' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Review after expiry'));
 if not (b->>'hold_expired')::boolean or exists(select 1 from public.occupancy where booking_id=bid) or (select status from public.cancellation_requests where id=req)<>'resolved' then raise exception 'Expired hold request must resolve without recreating inventory'; end if;
 begin perform public.app_command('decline_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Opposite resolved decision'));raise exception 'TEST: opposite resolved decision accepted';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 -- Direct RPC validation (without the HTTP schema) and privileged helper grants.
 if has_function_privilege('authenticated','private.cancellation_command(text,jsonb)','EXECUTE') or has_table_privilege('authenticated','public.cancellation_requests','UPDATE') then raise exception 'Direct request mutation exposed'; end if;
 for bad in select value from jsonb_array_elements(jsonb_build_array('{}'::jsonb,jsonb_build_object('id',bid,'reason',''),jsonb_build_object('id',bid,'reason',repeat('x',1001)),jsonb_build_object('id',bid,'reason',42),jsonb_build_object('id','not-a-uuid','reason','Reason'),jsonb_build_object('id',bid,'reason','Reason','decided_by',sa))) loop
  begin perform public.app_command('approve_cancellation',bad);raise exception 'TEST: malformed decision accepted';
  exception when others then if sqlerrm not like 'INVALID:%' then raise; end if; end;
 end loop;
 -- Fully paid event: requests preserve capacity and valid tickets; approval
 -- voids tickets exactly once, and refund accounting remains explicit.
 insert into public.packages(id,title,unit_price_centavos,max_guests,published) values(pkg,'Approval event package',10000,20,true);
 perform public.app_command('upsert_event',jsonb_build_object('id',ev,'package_id',pkg,'title','Approval event','starts_at',now()+interval '20 days','ends_at',now()+interval '20 days 2 hours','capacity',4,'published',true));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','event','event_id',ev,'guests',2,'idempotency_key','approval-event'));
 bid:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 paid:=public.app_command('record_cash_payment',jsonb_build_object('booking_id',bid,'amount_centavos',20000,'idempotency_key','approval-event-paid'));
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Staff event request'));
 req:=(b->>'cancellation_request_id')::uuid;
 if (select count(*) from public.tickets where booking_id=bid and status='valid')<>2 or b->>'status'<>'confirmed' then raise exception 'Request changed event admission'; end if;
 if (public.app_read('summary','{"kind":"event"}')->>'pending_cancellations')::integer<>1 or (public.app_read('summary','{"kind":"package"}')->>'pending_cancellations')::integer<>0 then raise exception 'Open queue kind scope lost'; end if;
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',bid,'reason','Staff event bypass'));raise exception 'TEST: staff event bypass';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Event approval'));
 if (select count(*) from public.tickets where booking_id=bid and status='void')<>2 or not (b->>'refund_requires_review')::boolean then raise exception 'Event approval failed to void or flag undefined policy'; end if;
 perform public.app_command('record_refund',jsonb_build_object('payment_id',paid->>'id','amount_centavos',20000,'reason','Reviewed full return','idempotency_key','approved-event-refund'));
 if (select count(*) from public.refunds where booking_id=bid)<>1 then raise exception 'Explicit refund missing'; end if;
 -- Customer unpaid direct cancellation remains available.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',now()+interval '12 days','guests',2,'idempotency_key','direct-unpaid'));
 b:=public.app_command('cancel_booking',jsonb_build_object('id',b->>'id','reason','Customer unpaid cancellation'));
 if b->>'status'<>'cancelled' then raise exception 'Unpaid self cancellation regressed'; end if;
 -- Staff package requests obey the same gate. The 1-3-day case takes
 -- precedence over next-day-of-creation full refunds.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','package','customer_id',c,'package_id',pkg,'resource_id',room,'starts_at',now()+interval '15 days','guests',2,'idempotency_key','package-approval'));
 bid:=(b->>'id')::uuid;
 perform public.app_command('record_cash_payment',jsonb_build_object('booking_id',bid,'amount_centavos',20000,'idempotency_key','package-cash'));
 begin perform public.app_command('cancel_booking',jsonb_build_object('id',bid,'reason','Staff package bypass'));raise exception 'TEST: staff package bypass';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Package cancellation request'));
 req:=(b->>'cancellation_request_id')::uuid;
 update public.bookings set created_at=now()-interval '1 day',starts_at=now()+interval '2 days',ends_at=now()+interval '2 days 2 hours' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Package approved'));
 if (b->>'refund_percent')::integer<>50 then raise exception '1-3 days must precede next-day creation policy'; end if;
 -- A request submitted on the service's Manila date gets zero percent.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','package','customer_id',c,'package_id',pkg,'resource_id',room,'starts_at',now()+interval '16 days','guests',2,'idempotency_key','same-day-approval'));
 bid:=(b->>'id')::uuid;
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Same day cancellation'));
 req:=(b->>'cancellation_request_id')::uuid;
 update public.bookings set created_at=now()-interval '1 day',starts_at=now(),ends_at=now()+interval '2 hours' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Same day approved'));
 if (b->>'refund_percent')::integer<>0 then raise exception 'Same Manila day must precede next-day creation policy'; end if;
 if not exists(select 1 from public.audit_log where entity_id=bid and action='approve_cancellation' and actor_role='super_admin') then raise exception 'Decision audit role snapshot missing'; end if;
 -- Pending requests do not stop the independent event hold expiry either.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','event','event_id',ev,'guests',1,'idempotency_key','event-expiry-request'));
 bid:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 b:=public.app_command('request_cancellation',jsonb_build_object('id',bid,'reason','Unpaid event request'));
 req:=(b->>'cancellation_request_id')::uuid;
 update public.bookings set hold_expires_at=now()-interval '1 second' where id=bid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 b:=public.app_command('approve_cancellation',jsonb_build_object('id',bid,'request_id',req,'reason','Event hold review'));
 if not (b->>'hold_expired')::boolean or exists(select 1 from public.tickets where booking_id=bid) or (select status from public.cancellation_requests where id=req)<>'resolved' then raise exception 'Pending event expiry changed ticket inventory'; end if;
 -- Exercise SELECT under the actual non-owner role: JWT claims alone do not
 -- activate RLS for the database owner running this fixture.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_customer,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',now()+interval '25 days','guests',2,'idempotency_key','other-owner-rls'));
 other_booking:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 b:=public.app_command('request_cancellation',jsonb_build_object('id',other_booking,'reason','Other customer history'));
 other_request:=(b->>'cancellation_request_id')::uuid;
 execute 'set local role authenticated';
 if current_user<>'authenticated' then raise exception 'RLS test is not authenticated'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 if not exists(select 1 from public.cancellation_requests where id=req) or exists(select 1 from public.cancellation_requests where id=other_request) then raise exception 'Owner history visibility or exclusion failed'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_customer,'role','authenticated')::text,true);
 if exists(select 1 from public.cancellation_requests where id=req) or not exists(select 1 from public.cancellation_requests where id=other_request) then raise exception 'Other Customer history visibility or exclusion failed'; end if;
 foreach actor in array array[s,a,sa] loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  if (select count(*) from public.cancellation_requests where id in (req,other_request))<>2 then raise exception 'Operational history visibility failed for %',actor; end if;
 end loop;
 execute 'reset role';
 execute 'set local role anon';
 perform set_config('request.jwt.claims','{"role":"anon"}',true);
 begin
  perform 1 from public.cancellation_requests;
  raise exception 'TEST: anonymous history SELECT was allowed';
 exception when insufficient_privilege then null;
 end;
 execute 'reset role';
end $test$;
rollback;
