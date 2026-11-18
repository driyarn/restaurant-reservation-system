-- One durable attempt reserves money before any provider network request.
select pg_advisory_xact_lock(7281941);
create function pg_temp.process_refund_replace(definition text,old_text text,new_text text) returns text language plpgsql as $$
begin
 definition:=replace(definition,E'\r\n',E'\n'); old_text:=replace(old_text,E'\r\n',E'\n'); new_text:=replace(new_text,E'\r\n',E'\n');
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'Unexpected Xendit refund migration function shape: %',old_text; end if;
 return replace(definition,old_text,new_text);
end $$;
create table public.xendit_refund_operations (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id),
 payment_id uuid not null references public.payments(id),
 request_id uuid not null references public.refund_requests(id),
 amount_centavos integer not null check(amount_centavos>0),
 reference_id text generated always as (id::text) stored unique,
 idempotency_key text not null unique check(length(btrim(idempotency_key)) between 1 and 200),
 status text not null default 'creating' check(status in ('creating','pending','succeeded','failed','review')),
 provider_refund_id text unique,
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 creation_claimed_at timestamptz, failure_code text check(failure_code in ('provider_failed','verification_required'))
);
create index xendit_refunds_booking on public.xendit_refund_operations(booking_id);
create index xendit_refunds_request on public.xendit_refund_operations(request_id);
create index xendit_refunds_payment on public.xendit_refund_operations(payment_id);
create index xendit_refunds_actor on public.xendit_refund_operations(created_by);
create unique index xendit_refunds_one_unresolved_payment on public.xendit_refund_operations(payment_id) where status in ('creating','pending','review');
alter table public.xendit_refund_operations enable row level security;
revoke all on public.xendit_refund_operations from public,anon,authenticated;
grant select on public.xendit_refund_operations to authenticated;
grant select on public.xendit_refund_operations to service_role;
create policy xendit_refund_operations_read on public.xendit_refund_operations for select to authenticated using (
 (select private.current_role()) in ('staff','admin','super_admin') or
 ((select private.current_role())='customer' and exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())))
);

create function private.prepare_xendit_refund(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); pay public.payments; b public.bookings; req public.refund_requests; op public.xendit_refund_operations;
 pid uuid; rid uuid; n bigint; key text; returned bigint; reserved bigint;
begin
 perform pg_advisory_xact_lock(7281941);
 if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=a and p.role in ('admin','super_admin') and p.active and p.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) then raise exception 'FORBIDDEN: active verified administrator required'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('payment_id','request_id','amount_centavos','idempotency_key'))
  or jsonb_typeof(p_payload->'payment_id') is distinct from 'string' or jsonb_typeof(p_payload->'request_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'idempotency_key') is distinct from 'string' or jsonb_typeof(p_payload->'amount_centavos') is distinct from 'number'
  or (p_payload->>'amount_centavos') !~ '^[0-9]+$' then raise exception 'INVALID: refund operation payload'; end if;
 begin pid:=(p_payload->>'payment_id')::uuid; rid:=(p_payload->>'request_id')::uuid; n:=(p_payload->>'amount_centavos')::bigint;
 exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID: refund operation identifiers or amount'; end;
 key:=btrim(p_payload->>'idempotency_key');
 if n<=0 or n>2147483647 or length(key) not between 1 and 200 then raise exception 'INVALID: positive refund amount and idempotency key required'; end if;
 select * into b from public.bookings where id=(select booking_id from public.payments where id=pid) for update;
 if not found then raise exception 'NOT_FOUND: payment'; end if;
 select * into pay from public.payments where id=pid for update;
 select * into req from public.refund_requests where id=rid and booking_id=b.id for update;
 if not found then raise exception 'NOT_FOUND: refund request'; end if;
 select * into op from public.xendit_refund_operations where idempotency_key=key;
 if found then
  if op.payment_id<>pid or op.request_id<>rid or op.amount_centavos<>n then raise exception 'CONFLICT: idempotency key already used'; end if;
  return to_jsonb(op);
 end if;
 if pay.method<>'xendit' or pay.status<>'paid' or nullif(pay.provider_payment_id,'') is null then raise exception 'INVALID: paid Xendit receipt required'; end if;
 if b.status<>'cancelled' or req.status<>'approved' then raise exception 'CONFLICT: cancelled booking and approved request required'; end if;
 select * into op from public.xendit_refund_operations where payment_id=pid and status in ('creating','pending','review');
 if found then
  if op.request_id<>rid then raise exception 'CONFLICT: receipt already has an unresolved refund'; end if;
  if op.amount_centavos<>n then raise exception 'CONFLICT: confirmed amount differs from unresolved refund'; end if;
  return to_jsonb(op);
 end if;
 select coalesce(sum(amount_centavos),0) into returned from public.refunds where booking_id=b.id;
 select coalesce(sum(amount_centavos),0) into reserved from public.xendit_refund_operations where request_id=rid and status in ('creating','pending','review');
 if n>req.baseline_refunded_centavos+req.approved_amount_centavos-returned-reserved then raise exception 'INVALID: refund exceeds unreserved approved amount'; end if;
 if n>pay.amount_centavos-(select coalesce(sum(amount_centavos),0) from public.refunds where payment_id=pid)
  -(select coalesce(sum(amount_centavos),0) from public.xendit_refund_operations where payment_id=pid and status in ('creating','pending','review')) then raise exception 'INVALID: refund exceeds unreserved receipt'; end if;
 select coalesce(sum(amount_centavos),0) into reserved from public.xendit_refund_operations where booking_id=b.id and status in ('creating','pending','review');
 if n>private.remaining_refund_request(b.id)-reserved then raise exception 'INVALID: refund exceeds unreserved policy entitlement'; end if;
 -- Ordinary receipts cannot consume entitlement belonging to reconciliation receipts.
 if not pay.reconciliation_required and b.refund_percent is not null and n>
  floor(private.paid(b.id)*b.refund_percent/100.0)
  -(select coalesce(sum(f.amount_centavos),0) from public.refunds f join public.payments p on p.id=f.payment_id where f.booking_id=b.id and not p.reconciliation_required)
  -(select coalesce(sum(o.amount_centavos),0) from public.xendit_refund_operations o join public.payments p on p.id=o.payment_id where o.booking_id=b.id and not p.reconciliation_required and o.status in ('creating','pending','review')) then raise exception 'INVALID: refund exceeds ordinary policy entitlement'; end if;
 insert into public.xendit_refund_operations(booking_id,payment_id,request_id,amount_centavos,idempotency_key,created_by) values(b.id,pid,rid,n::integer,key,a) returning * into op;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,'prepare_xendit_refund','bookings',b.id,jsonb_build_object('operation_id',op.id,'amount_centavos',n));
 return to_jsonb(op);
end $$;

create function private.claim_xendit_refund(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.xendit_refund_operations; submit boolean:=false;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 select * into op from public.xendit_refund_operations where id=p_id for update;
 if not found then raise exception 'NOT_FOUND: refund operation'; end if;
 if op.status='creating' and op.creation_claimed_at is null then
  update public.xendit_refund_operations set creation_claimed_at=now(),updated_at=now() where id=p_id returning * into op;
  submit:=true;
 end if;
 return to_jsonb(op)||jsonb_build_object('submit',submit);
end $$;

create function private.update_xendit_refund(p_id uuid,p_result jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare op public.xendit_refund_operations; pay public.payments; state text:=p_result->>'status'; provider_id text; result jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 select * into op from public.xendit_refund_operations where id=p_id for update;
 if not found then raise exception 'NOT_FOUND: refund operation'; end if;
 select * into pay from public.payments where id=op.payment_id;
 if state in ('SUCCEEDED','FAILED') then
  provider_id:=nullif(p_result->>'refund_id','');
  if provider_id is null or p_result->>'payment_id' is distinct from pay.provider_payment_id
   or p_result->>'currency' is distinct from 'PHP' or p_result->>'reference_id' is distinct from op.reference_id
   or jsonb_typeof(p_result->'amount_centavos') is distinct from 'number' or (p_result->>'amount_centavos') is distinct from op.amount_centavos::text
   or (op.provider_refund_id is not null and op.provider_refund_id<>provider_id) then raise exception 'INVALID: verified provider refund identity required'; end if;
 elsif state in ('pending','review') then
  provider_id:=nullif(p_result->>'provider_refund_id','');
  if op.provider_refund_id is not null and provider_id is not null and op.provider_refund_id<>provider_id then raise exception 'INVALID: provider refund identity changed'; end if;
 else raise exception 'INVALID: verified provider status required'; end if;
 if op.status='succeeded' then
  if state<>'SUCCEEDED' then raise exception 'CONFLICT: settled refund cannot change'; end if;
  return to_jsonb(op);
 end if;
 if op.status='failed' then
  if state<>'FAILED' then raise exception 'CONFLICT: failed refund cannot change'; end if;
  return to_jsonb(op);
 end if;
 if state='SUCCEEDED' then
  -- Remove this reservation within the same transaction as ledger settlement.
  update public.xendit_refund_operations set status='succeeded',provider_refund_id=provider_id,failure_code=null,updated_at=now() where id=p_id returning * into op;
  result:=private.provider_refund(jsonb_build_object('payment_id',op.payment_id,'actor_id',op.created_by,'amount_centavos',op.amount_centavos,'reason','Confirmed Xendit refund','provider_refund_id',provider_id,'idempotency_key','xendit-operation:'||op.id::text));
  if (result->>'amount_centavos')::integer<>op.amount_centavos or result->>'provider_refund_id' is distinct from provider_id then raise exception 'CONFLICT: existing ledger refund differs'; end if;
 else
  update public.xendit_refund_operations set status=case when state='FAILED' then 'failed' else state end,provider_refund_id=coalesce(provider_id,provider_refund_id),failure_code=case when state='FAILED' then 'provider_failed' when state='review' then 'verification_required' end,updated_at=now() where id=p_id returning * into op;
 end if;
 return to_jsonb(op);
end $$;

create function public.prepare_xendit_refund(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.prepare_xendit_refund(p_payload) $$;
create function public.claim_xendit_refund(p_id uuid) returns jsonb language sql security invoker set search_path='' as $$ select private.claim_xendit_refund(p_id) $$;
create function public.update_xendit_refund(p_id uuid,p_result jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.update_xendit_refund(p_id,p_result) $$;
revoke all on function private.prepare_xendit_refund(jsonb),public.prepare_xendit_refund(jsonb),private.claim_xendit_refund(uuid),public.claim_xendit_refund(uuid),private.update_xendit_refund(uuid,jsonb),public.update_xendit_refund(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.prepare_xendit_refund(jsonb),public.prepare_xendit_refund(jsonb) to authenticated;
grant execute on function private.claim_xendit_refund(uuid),public.claim_xendit_refund(uuid),private.update_xendit_refund(uuid,jsonb),public.update_xendit_refund(uuid,jsonb) to service_role;

-- Protect every existing cash/manual/provider ledger insert, including other receipts.
create function private.guard_reserved_refund() returns trigger language plpgsql security definer set search_path='' as $$
declare reserved bigint; pay public.payments;
begin
 perform pg_advisory_xact_lock(7281941);
 select * into pay from public.payments where id=new.payment_id;
 if exists(select 1 from public.xendit_refund_operations o where o.provider_refund_id=new.provider_refund_id and (o.payment_id<>new.payment_id or o.amount_centavos<>new.amount_centavos)) then raise exception 'CONFLICT: provider refund differs from reserved operation'; end if;
 select coalesce(sum(o.amount_centavos),0) into reserved from public.xendit_refund_operations o
  where o.payment_id=new.payment_id and o.status in ('creating','pending','review') and (o.provider_refund_id is null or o.provider_refund_id is distinct from new.provider_refund_id);
 if new.amount_centavos+reserved>pay.amount_centavos-(select coalesce(sum(amount_centavos),0) from public.refunds where payment_id=new.payment_id) then raise exception 'CONFLICT: refund amount reserved by Xendit operation'; end if;
 select coalesce(sum(o.amount_centavos),0) into reserved from public.xendit_refund_operations o
  where o.booking_id=new.booking_id and o.status in ('creating','pending','review') and (o.provider_refund_id is null or o.provider_refund_id is distinct from new.provider_refund_id);
 if reserved>0 and new.amount_centavos+reserved>private.remaining_refund_request(new.booking_id) then raise exception 'CONFLICT: policy amount reserved by Xendit operation'; end if;
 if not pay.reconciliation_required and exists(select 1 from public.bookings b where b.id=new.booking_id and b.refund_percent is not null and
  new.amount_centavos
  +(select coalesce(sum(f.amount_centavos),0) from public.refunds f join public.payments p on p.id=f.payment_id where f.booking_id=b.id and not p.reconciliation_required)
  +(select coalesce(sum(o.amount_centavos),0) from public.xendit_refund_operations o join public.payments p on p.id=o.payment_id where o.booking_id=b.id and not p.reconciliation_required and o.status in ('creating','pending','review') and (o.provider_refund_id is null or o.provider_refund_id is distinct from new.provider_refund_id))
  >floor(private.paid(b.id)*b.refund_percent/100.0)) then raise exception 'CONFLICT: ordinary policy amount reserved by Xendit operation'; end if;
 if exists(select 1 from public.refund_requests r where r.booking_id=new.booking_id and r.status='approved' and
  new.amount_centavos+(select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.booking_id=new.booking_id)
  +(select coalesce(sum(o.amount_centavos),0) from public.xendit_refund_operations o where o.request_id=r.id and o.status in ('creating','pending','review') and (o.provider_refund_id is null or o.provider_refund_id is distinct from new.provider_refund_id))>r.baseline_refunded_centavos+r.approved_amount_centavos
  and exists(select 1 from public.xendit_refund_operations o where o.request_id=r.id and o.status in ('creating','pending','review') and (o.provider_refund_id is null or o.provider_refund_id is distinct from new.provider_refund_id))) then raise exception 'CONFLICT: approved amount reserved by Xendit operation'; end if;
 return new;
end $$;
revoke all on function private.guard_reserved_refund() from public,anon,authenticated;
create trigger guard_reserved_refund before insert on public.refunds for each row execute function private.guard_reserved_refund();

do $migration$
declare definition text;
begin
 definition:=pg_get_functiondef('private.check_customer_obligations(uuid)'::regprocedure);
 definition:=pg_temp.process_refund_replace(definition,$old$ if exists(select 1 from public.refund_requests r join public.bookings b on b.id=r.booking_id$old$,
 $new$ if exists(select 1 from public.xendit_refund_operations o join public.bookings b on b.id=o.booking_id where b.customer_id=p_user_id and o.status in ('creating','pending','review')) then raise exception 'CONFLICT: resolve pending Xendit refunds before deleting your account'; end if;
 if exists(select 1 from public.refund_requests r join public.bookings b on b.id=r.booking_id$new$);
 execute definition;
 -- A provider success must settle after the original administrator becomes inactive.
 -- Only the verified operation settlement's exact attribution and key qualify.
 definition:=pg_get_functiondef('private.provider_refund(jsonb)'::regprocedure);
 definition:=pg_temp.process_refund_replace(definition,$old$if not exists(select 1 from public.profiles where id=a and role in ('admin','super_admin') and active) then$old$,
 $new$if not exists(select 1 from public.profiles where id=a and role in ('admin','super_admin') and active)
 and not exists(select 1 from public.xendit_refund_operations o where o.status='succeeded' and o.created_by=a and o.payment_id=(p_payload->>'payment_id')::uuid and o.provider_refund_id=p_payload->>'provider_refund_id' and o.amount_centavos=n and p_payload->>'idempotency_key'='xendit-operation:'||o.id::text) then$new$);
 execute definition;
end $migration$;
drop function pg_temp.process_refund_replace(text,text,text);

