-- Run against a disposable development database; every fixture rolls back.
begin;
do $test$
declare customer_id uuid:=gen_random_uuid(); operator_id uuid; room uuid:=gen_random_uuid();
 operator_role text; booking_id uuid; result jsonb; blocked boolean;
begin
 insert into auth.users(id,email) values(customer_id,customer_id||'@example.invalid');
 foreach operator_role in array array['staff','admin','super_admin'] loop
  room:=gen_random_uuid();
  insert into public.resources(id,label,capacity) values(room,'Completion test '||operator_role,8);
  operator_id:=gen_random_uuid();
  insert into auth.users(id,email) values(operator_id,operator_id||'@example.invalid');
  update public.profiles set role=operator_role where id=operator_id;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',operator_id,'role','authenticated')::text,true);
  result:=public.app_command('create_booking',jsonb_build_object('kind','table','customer_id',customer_id,'resource_id',room,'starts_at',now()+interval '7 days','guests',2,'idempotency_key','completion-'||operator_role));
  booking_id:=(result->>'id')::uuid;
  perform public.app_command('record_cash_payment',jsonb_build_object('id',booking_id,'amount_centavos',50000,'idempotency_key','completion-payment-'||operator_role));
  blocked:=false;
  begin
   perform public.app_command('complete_booking',jsonb_build_object('id',booking_id));
  exception when others then
   if sqlerrm='CONFLICT: invalid booking transition' then blocked:=true; else raise; end if;
  end;
  if not blocked then raise exception '% completed a future reservation',operator_role; end if;
  if (select status from public.bookings where id=booking_id)<>'confirmed' then raise exception 'Rejected completion changed booking status'; end if;
  update public.bookings set starts_at=now(),ends_at=now()+interval '2 hours' where id=booking_id;
  result:=public.app_command('complete_booking',jsonb_build_object('id',booking_id));
  if result->>'status'<>'completed' then raise exception '% could not complete at scheduled start',operator_role; end if;
 end loop;
end $test$;
select 'Reservation completion schedule guards passed' as result;
rollback;
