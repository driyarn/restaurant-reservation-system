begin;
do $test$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); pay2 uuid:=gen_random_uuid(); req jsonb; op jsonb; claimed jsonb; result jsonb; verified jsonb;
begin
 insert into auth.users(id,email,email_confirmed_at) values(c,'process-c@example.invalid',now()),(a,'process-a@example.invalid',now());
 update public.profiles set role='admin' where id=a;
 insert into public.resources(id,label,capacity) values(room,'Process room',4);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,refund_percent)
 values(b,c,c,'customer','table',room,now()+interval '7 days',now()+interval '7 days 2 hours',2,'cancelled','Process table',1000,2000,'process-fixture',50);
 insert into public.payments(id,booking_id,amount_centavos,method,status,idempotency_key,created_by,provider_payment_id) values(pay,b,1000,'xendit','paid','process-payment',a,'py-process'),(pay2,b,1000,'xendit','paid','process-payment2',a,'py-process2');
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 req:=public.refund_request_command('request_refund',jsonb_build_object('id',b,'reason','Please refund'));
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 req:=public.refund_request_command('approve_refund_request',jsonb_build_object('id',b,'request_id',req->>'id','reason','Reviewed','amount_centavos',1000));
 insert into public.xendit_refund_operations(booking_id,payment_id,request_id,amount_centavos,idempotency_key,status,created_by,provider_refund_id) values(b,pay,(req->>'id')::uuid,1000,'retired-op','review',a,'rfd-confirmed');
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',pay,'actor_id',a,'amount_centavos',1000,'reason','Confirmed externally','provider_refund_id','rfd-confirmed','idempotency_key','record-confirmed'));
 perform public.finalize_provider_refund(jsonb_build_object('payment_id',pay,'actor_id',a,'amount_centavos',1000,'reason','Confirmed externally','provider_refund_id','rfd-confirmed','idempotency_key','record-confirmed'));
 if not exists(select 1 from public.xendit_refund_operations where payment_id=pay and status='succeeded') then raise exception 'TEST: old hold remains unresolved'; end if;
 if (select count(*) from public.refunds where payment_id=pay)<>1 then raise exception 'TEST: duplicate ledger'; end if;
end $test$;
rollback;
