begin;
do $test$
declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid();
 b jsonb; p jsonb; q jsonb; bid uuid; later uuid; st timestamptz:=now()+interval '7 days';
begin
 insert into auth.users(id,email) values(c,c||'@example.invalid'),(s,s||'@example.invalid'),(admin_id,admin_id||'@example.invalid');
 update public.profiles set role='staff' where id=s;
 update public.profiles set role='super_admin' where id=admin_id;
 insert into public.resources(id,label,capacity) values(room,'Fee test',8);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key)
 values(legacy,c,c,'customer','table',room,st+interval '1 day',st+interval '1 day 2 hours',2,'pending','Legacy table',0,0,'legacy-table');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st,'guests',2,'idempotency_key','new-table-fee'));
 bid:=(b->>'id')::uuid;
 if (b->>'total_centavos')::integer<>50000 then raise exception 'New table must cost 50000'; end if;
 if (b->>'hold_expires_at')::timestamptz is distinct from now()+interval '30 minutes' then raise exception 'Table needs 30-minute hold'; end if;
 b:=public.app_command('update_booking',jsonb_build_object('id',bid,'guests',3));
 if (b->>'total_centavos')::integer<>50000 then raise exception 'Table edit multiplied fee'; end if;
 q:=public.booking_quote(jsonb_build_object('id',legacy,'guests',3));
 if (q->>'total_centavos')::integer<>0 then raise exception 'Legacy table repriced'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',s,'role','authenticated')::text,true);
 begin
  perform public.app_command('confirm_booking',jsonb_build_object('id',bid));
  raise exception 'TEST unpaid table confirmed';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 p:=public.app_command('record_cash_payment',jsonb_build_object('booking_id',bid,'amount_centavos',20000,'idempotency_key','partial-cash'));
 if (select status from public.bookings where id=bid)<>'pending' then raise exception 'Partial payment confirmed table'; end if;
 p:=public.app_command('record_cash_payment',jsonb_build_object('booking_id',bid,'amount_centavos',30000,'idempotency_key','balance-cash'));
 if (select status from public.bookings where id=bid)<>'confirmed' or (select hold_expires_at from public.bookings where id=bid) is not null then raise exception 'Full cash did not confirm'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st+interval '2 days','guests',2,'idempotency_key','late-table-fee'));
 bid:=(b->>'id')::uuid;
 p:=public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',bid,'idempotency_key','xendit-attempt'));
 if p->>'method'<>'xendit' then raise exception 'New checkout must use Xendit'; end if;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',bid,'provider_checkout_id','ps-table','checkout_url','https://xen.to/table'));
 update public.bookings set hold_expires_at=now()-interval '1 second' where id=bid;
 perform public.availability('{}');
 if exists(select 1 from public.occupancy where booking_id=bid) then raise exception 'Expired hold retains occupancy'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st+interval '2 days','guests',2,'idempotency_key','replacement-table'));
 later:=(b->>'id')::uuid;
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 q:=jsonb_build_object('booking_id',bid,'provider_event_id','xendit:evt-table','provider_checkout_id','ps-table','provider_payment_id','py-table','amount_centavos',50000,'currency','PHP');
 p:=public.apply_provider_payment(q);
 perform public.apply_provider_payment(q);
 perform public.apply_provider_payment(q||'{"provider_event_id":"xendit:evt-table-again"}'::jsonb);
 if not (p->>'reconciliation_required')::boolean or (select status from public.bookings where id=bid)='confirmed' then raise exception 'Late overlapping payment confirmed'; end if;
 if (select count(*) from public.payments where provider_payment_id='py-table')<>1 then raise exception 'Duplicate receipt'; end if;
 if not exists(select 1 from public.occupancy where booking_id=later) then raise exception 'Late payment displaced replacement'; end if;
 -- A different late receipt may confirm only after re-acquiring a free slot.
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st+interval '3 days','guests',2,'idempotency_key','free-late-table'));
 bid:=(b->>'id')::uuid;
 p:=public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',bid,'idempotency_key','free-late-checkout'));
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.claim_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',bid));
 begin
  perform public.claim_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',bid));
  raise exception 'TEST: claimed twice';
 exception when others then if sqlerrm not like 'CONFLICT:%reconciliation%' then raise; end if; end;
 perform public.finalize_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',bid,'provider_checkout_id','ps-free','checkout_url','https://dev.xen.to/free'));
 update public.bookings set hold_expires_at=now()-interval '1 second' where id=bid;
 q:=jsonb_build_object('booking_id',bid,'provider_event_id','xendit:evt-free','provider_checkout_id','ps-free','provider_payment_id','py-free','amount_centavos',50000,'currency','PHP');
 p:=public.apply_provider_payment(q);
 if (p->>'reconciliation_required')::boolean or (select status from public.bookings where id=bid)<>'confirmed' or not exists(select 1 from public.occupancy where booking_id=bid) then raise exception 'Free late payment not confirmed'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st+interval '4 days','guests',2,'idempotency_key','short-hold-table'));
 bid:=(b->>'id')::uuid;
 update public.bookings set hold_expires_at=now()+interval '5 minutes' where id=bid;
 begin
  perform public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',bid,'idempotency_key','short-hold-checkout'));
  raise exception 'TEST: short hold checkout created';
 exception when others then if sqlerrm not like 'CONFLICT:%minutes%' then raise; end if; end;
 if exists(select 1 from public.payments where booking_id=bid) then raise exception 'Short hold stranded a creating attempt'; end if;
 -- Refunds only record an already verified provider result. This service RPC
 -- must retain method, actor, idempotency and cumulative caps for Xendit too.
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 select to_jsonb(payments.*) into p from public.payments where provider_payment_id='py-table';
 q:=jsonb_build_object('payment_id',p->>'id','actor_id',s,'amount_centavos',30000,'reason','Provider completed return','provider_refund_id','rfd-table-1','idempotency_key','refund-table-1');
 begin
  perform public.finalize_provider_refund(q);
  raise exception 'TEST: staff reconciled online refund';
 exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 q:=q||jsonb_build_object('actor_id',admin_id);
 b:=public.finalize_provider_refund(q);
 if b->>'method'<>'xendit' or b->>'created_by'<>admin_id::text then raise exception 'Refund method or actor lost'; end if;
 if public.finalize_provider_refund(q)->>'id'<>b->>'id' then raise exception 'Refund replay duplicated'; end if;
 begin
  perform public.finalize_provider_refund(q||'{"provider_refund_id":"rfd-table-2","idempotency_key":"refund-table-2","amount_centavos":20001}'::jsonb);
  raise exception 'TEST: cumulative over-refund accepted';
 exception when others then if sqlerrm not like 'INVALID: refund exceeds payment%' then raise; end if; end;
 perform public.finalize_provider_refund(q||'{"provider_refund_id":"rfd-table-2","idempotency_key":"refund-table-2","amount_centavos":20000}'::jsonb);
 if (select sum(amount_centavos) from public.refunds where payment_id=(p->>'id')::uuid)<>50000 then raise exception 'Refund accounting incorrect'; end if;
 if not exists(select 1 from public.audit_log where actor_id=admin_id and action='provider_refund' and entity_id=(p->>'booking_id')::uuid) then raise exception 'Refund audit missing'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 b:=public.app_command('create_booking',jsonb_build_object('kind','table','resource_id',room,'starts_at',st+interval '5 days','guests',2,'idempotency_key','cancel-before-claim'));
 bid:=(b->>'id')::uuid;
 p:=public.app_command('create_checkout_attempt',jsonb_build_object('booking_id',bid,'idempotency_key','cancel-claim-attempt'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
 perform public.app_command('cancel_booking',jsonb_build_object('id',bid,'reason','Cancelled before provider start'));
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 begin
  perform public.claim_provider_checkout(jsonb_build_object('payment_id',p->>'id','booking_id',bid));
  raise exception 'TEST: cancelled booking started provider checkout';
 exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
end $test$;
rollback;
select 'table fees, cash gating, hold release, late overlap and receipt deduplication verified' as result;
