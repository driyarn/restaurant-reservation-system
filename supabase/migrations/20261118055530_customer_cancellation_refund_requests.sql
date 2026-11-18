-- Cancellation remains atomic with availability, tickets and the Manila policy.
-- Approval records an entitlement; only existing confirmed refund paths settle it.
select pg_advisory_xact_lock(7281941);

create function pg_temp.refund_request_replace(definition text, old_text text, new_text text) returns text
language plpgsql as $$
begin
 definition:=replace(definition,E'\r\n',E'\n');
 old_text:=replace(old_text,E'\r\n',E'\n');
 new_text:=replace(new_text,E'\r\n',E'\n');
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then
  raise exception 'Unexpected refund request migration function shape: %',old_text;
 end if;
 return replace(definition,old_text,new_text);
end $$;

do $migration$
declare definition text:=pg_get_functiondef('private.cancellation_command(text,jsonb)'::regprocedure);
begin
 definition:=pg_temp.refund_request_replace(definition,
 $old$  if b.cancellation_request_id is not null then raise exception 'CONFLICT: decide the open cancellation request'; end if;
  if role_name='customer' and (received>0 or b.starts_at<=now() or exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending'))) then raise exception 'FORBIDDEN: staff assistance required'; end if;$old$,
 $new$  if role_name='customer' and b.starts_at<=now() then raise exception 'FORBIDDEN: cancellation is only available before the scheduled start'; end if;
  if b.cancellation_request_id is not null then
   if role_name<>'customer' then raise exception 'CONFLICT: decide the open cancellation request'; end if;
   update public.cancellation_requests set status='resolved',decided_by=a,decided_at=now(),decision_reason=reason,outcome='superseded_by_customer_cancellation'
    where id=b.cancellation_request_id and status='pending' returning * into request;
   update public.bookings set cancellation_request_id=null where id=b.id;
  end if;$new$);
 execute definition;
end $migration$;


create table public.refund_requests (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id),
 requested_by uuid not null references public.profiles(id),
 requested_at timestamptz not null default now(),
 request_reason text not null check(length(btrim(request_reason)) between 1 and 1000),
 status text not null default 'pending' check(status in ('pending','approved','declined','fulfilled')),
 decided_by uuid references public.profiles(id), decided_at timestamptz,
 decision_reason text check(length(btrim(decision_reason)) between 1 and 1000),
 approved_amount_centavos bigint check(approved_amount_centavos>0),
 baseline_refunded_centavos bigint check(baseline_refunded_centavos>=0), fulfilled_at timestamptz,
 check ((status='pending' and decided_by is null and decided_at is null and decision_reason is null and approved_amount_centavos is null and baseline_refunded_centavos is null)
  or (status='declined' and decided_by is not null and decided_at is not null and decision_reason is not null and approved_amount_centavos is null and baseline_refunded_centavos is null)
  or (status in ('approved','fulfilled') and decided_by is not null and decided_at is not null and decision_reason is not null and approved_amount_centavos is not null and baseline_refunded_centavos is not null)),
 check ((status='fulfilled')=(fulfilled_at is not null))
);
create unique index one_open_refund_request on public.refund_requests(booking_id) where status in ('pending','approved');
create index refund_requests_requested_by on public.refund_requests(requested_by);
create index refund_requests_decided_by on public.refund_requests(decided_by);
alter table public.refund_requests enable row level security;
revoke all on public.refund_requests from public,anon,authenticated;
grant select on public.refund_requests to authenticated;
create policy refund_requests_read on public.refund_requests for select to authenticated using (
 (select private.current_role()) in ('staff','admin','super_admin') or
 ((select private.current_role())='customer' and exists(select 1 from public.bookings b where b.id=booking_id and b.customer_id=(select auth.uid())))
);

-- Late receipts flagged for reconciliation have always been returnable outside
-- the booking policy. Apply the policy only to its ordinary receipt bucket.
create function private.remaining_refund_request(p_booking uuid) returns bigint
language sql stable set search_path='' as $$
 select greatest(0,
  case when b.refund_percent is null then coalesce(sum(p.amount_centavos) filter(where not p.reconciliation_required),0)
   else floor(coalesce(sum(p.amount_centavos) filter(where not p.reconciliation_required),0)*b.refund_percent/100.0)::bigint end
  -coalesce(sum((select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.payment_id=p.id)) filter(where not p.reconciliation_required),0)
  +coalesce(sum(greatest(0,p.amount_centavos-(select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.payment_id=p.id))) filter(where p.reconciliation_required),0)
 )::bigint from public.bookings b left join public.payments p on p.booking_id=b.id and p.status='paid' where b.id=p_booking group by b.id
$$;
revoke all on function private.remaining_refund_request(uuid) from public,anon,authenticated;

create function public.refund_request_command(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); r text; b public.bookings; request public.refund_requests;
 bid uuid; rid uuid; reason text; amount bigint; received bigint; returned bigint; remaining bigint;
begin
 select p.role into r from public.profiles p join auth.users u on u.id=p.id
  where p.id=a and p.active and p.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false);
 if a is null or r is null then raise exception 'FORBIDDEN: active verified account required'; end if;
 if p_action not in ('request_refund','approve_refund_request','decline_refund_request') or p_action is null then raise exception 'INVALID: refund request action'; end if;
 if p_action='request_refund' and r<>'customer' then raise exception 'FORBIDDEN: Customer request required'; end if;
 if p_action<>'request_refund' and r not in ('admin','super_admin') then raise exception 'FORBIDDEN: administrator approval required'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'INVALID: refund request payload'; end if;
 if exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('id','reason','request_id','amount_centavos'))
  or jsonb_typeof(p_payload->'id') is distinct from 'string' or jsonb_typeof(p_payload->'reason') is distinct from 'string' then raise exception 'INVALID: booking and reason required'; end if;
 reason:=nullif(btrim(p_payload->>'reason'),'');
 if reason is null or length(reason)>1000 then raise exception 'INVALID: reason must contain 1 to 1000 characters'; end if;
 begin bid:=(p_payload->>'id')::uuid; exception when invalid_text_representation then raise exception 'INVALID: booking ID'; end;
 if p_action='request_refund' then
  if p_payload ? 'request_id' or p_payload ? 'amount_centavos' then raise exception 'INVALID: unexpected decision fields'; end if;
 else
  if jsonb_typeof(p_payload->'request_id') is distinct from 'string' then raise exception 'INVALID: request ID required'; end if;
  begin rid:=(p_payload->>'request_id')::uuid; exception when invalid_text_representation then raise exception 'INVALID: request ID'; end;
  if p_action='approve_refund_request' then
   if jsonb_typeof(p_payload->'amount_centavos') is distinct from 'number' or (p_payload->>'amount_centavos') !~ '^[0-9]+$' then raise exception 'INVALID: positive integer approval amount required'; end if;
   begin amount:=(p_payload->>'amount_centavos')::bigint; exception when numeric_value_out_of_range then raise exception 'INVALID: approval amount'; end;
   if amount<=0 then raise exception 'INVALID: positive approval amount required'; end if;
  elsif p_payload ? 'amount_centavos' then raise exception 'INVALID: unexpected approval amount'; end if;
 end if;
 perform pg_advisory_xact_lock(7281941);
 select * into b from public.bookings where id=bid for update;
 if not found or (r='customer' and b.customer_id<>a) then raise exception 'NOT_FOUND: booking'; end if;
 if p_action='request_refund' then
  select * into request from public.refund_requests where booking_id=b.id and status in ('pending','approved') for update;
  if found then return to_jsonb(request); end if;
  if b.status<>'cancelled' then raise exception 'CONFLICT: cancelled booking required'; end if;
 else
  select * into request from public.refund_requests where id=rid and booking_id=b.id for update;
  if not found then raise exception 'NOT_FOUND: refund request'; end if;
  if request.status<>'pending' then
   if (p_action='approve_refund_request' and request.status in ('approved','fulfilled') and request.approved_amount_centavos=amount)
    or (p_action='decline_refund_request' and request.status='declined') then return to_jsonb(request); end if;
   raise exception 'CONFLICT: refund request already decided';
  end if;
  if b.status<>'cancelled' then raise exception 'CONFLICT: cancelled booking required'; end if;
 end if;
 select coalesce(sum(amount_centavos),0) into received from public.payments where booking_id=b.id and status='paid';
 select coalesce(sum(amount_centavos),0) into returned from public.refunds where booking_id=b.id;
 remaining:=least(received-returned,private.remaining_refund_request(b.id));
 if p_action='request_refund' then
  if remaining<=0 then raise exception 'CONFLICT: no remaining refundable entitlement'; end if;
  insert into public.refund_requests(booking_id,requested_by,request_reason) values(b.id,a,reason) returning * into request;
 elsif p_action='approve_refund_request' then
  if amount>remaining then raise exception 'INVALID: approval exceeds remaining paid amount or policy entitlement'; end if;
  update public.refund_requests set status='approved',decided_by=a,decided_at=now(),decision_reason=reason,approved_amount_centavos=amount,baseline_refunded_centavos=returned where id=request.id returning * into request;
 else
  update public.refund_requests set status='declined',decided_by=a,decided_at=now(),decision_reason=reason where id=request.id returning * into request;
  -- An administrator's explicit decline completes a discretionary review.
  -- Known policy entitlements remain owed and continue to gate deletion.
  if b.refund_percent is null then update public.bookings set refund_requires_review=false,updated_at=now() where id=b.id; end if;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
  values(a,p_action,'refund_requests',request.id,jsonb_build_object('booking_id',b.id,'reason',reason,'amount_centavos',amount));
 return to_jsonb(request);
end $$;
revoke all on function public.refund_request_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.refund_request_command(text,jsonb) to authenticated;

create function private.fulfill_refund_requests() returns trigger
language plpgsql security definer set search_path='' as $$
declare request public.refund_requests;
begin
 perform pg_advisory_xact_lock(7281941);
 update public.refund_requests r set status='fulfilled',fulfilled_at=now()
  where r.booking_id=new.booking_id and r.status='approved' and
   (select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.booking_id=new.booking_id)>=r.baseline_refunded_centavos+r.approved_amount_centavos
  returning * into request;
 if found then
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
   values(new.created_by,'fulfill_refund_request','refund_requests',request.id,jsonb_build_object('booking_id',new.booking_id,'refund_id',new.id));
 end if;
 return new;
end $$;
revoke all on function private.fulfill_refund_requests() from public,anon,authenticated;
create trigger fulfill_refund_request after insert on public.refunds for each row execute function private.fulfill_refund_requests();

-- Extend the established account lifecycle rather than bypassing its gates.
do $migration$
declare definition text;
begin
 definition:=pg_get_functiondef('private.check_customer_obligations(uuid)'::regprocedure);
 definition:=pg_temp.refund_request_replace(definition,$old$ if exists(select 1 from public.payments p join public.bookings b on b.id=p.booking_id$old$,
 $new$ if exists(select 1 from public.refund_requests r join public.bookings b on b.id=r.booking_id where b.customer_id=p_user_id and r.status in ('pending','approved')) then
  raise exception 'CONFLICT: resolve pending refund requests before deleting your account';
 end if;
 if exists(select 1 from public.payments p join public.bookings b on b.id=p.booking_id$new$);
 execute definition;
 definition:=pg_get_functiondef('private.delete_customer_identity()'::regprocedure);
 definition:=pg_temp.refund_request_replace(definition,$old$ -- Invitation records carry duplicate personal data$old$,
 $new$ -- Scrub both customer notes and operations-authored decisions, retaining UUIDs.
 update public.refund_requests set
  request_reason=case when requested_by=old.id or (p.role='customer' and booking_id in (select id from public.bookings where customer_id=old.id)) then 'Account deleted' else request_reason end,
  decision_reason=case when decision_reason is not null and (decided_by=old.id or (p.role='customer' and booking_id in (select id from public.bookings where customer_id=old.id))) then 'Account deleted' else decision_reason end;
 update public.audit_log set details=private.scrub_deleted_customer_details(details)
  where entity_type='refund_requests' and entity_id in (select r.id from public.refund_requests r join public.bookings b on b.id=r.booking_id where b.customer_id=old.id);
 -- Invitation records carry duplicate personal data$new$);
 execute definition;
end $migration$;
