-- Preserve individual requests and decisions; the booking pointer identifies
-- only the current open request. Historical request timestamps are not a queue.
select pg_advisory_xact_lock(7281941);
create table public.cancellation_requests (
 id uuid primary key default gen_random_uuid(),
 booking_id uuid not null references public.bookings(id),
 requested_by uuid not null references public.profiles(id),
 requested_at timestamptz not null default now(),
 request_reason text not null,
 status text not null default 'pending' check(status in ('pending','approved','declined','resolved')),
 decided_by uuid references public.profiles(id),
 decided_at timestamptz,
 decision_reason text,
 decision text check(decision in ('approve','decline')),
 outcome text,
 check ((status='pending' and decided_at is null) or (status<>'pending' and decided_at is not null))
);
create unique index one_open_cancellation_request on public.cancellation_requests(booking_id) where status='pending';
alter table public.bookings add column cancellation_request_id uuid references public.cancellation_requests(id);
alter table public.cancellation_requests enable row level security;
revoke all on public.cancellation_requests from anon,authenticated;
grant select on public.cancellation_requests to authenticated;
create policy cancellation_history_read on public.cancellation_requests for select to authenticated using (
 exists(select 1 from public.bookings b where b.id=booking_id and
 (b.customer_id=(select auth.uid()) or (select private.current_role()) in ('staff','admin','super_admin')))
);

-- Import existing paid-customer assistance into the same queue without losing
-- the submitted time or reason. Completed historical requests remain history.
insert into public.cancellation_requests(booking_id,requested_by,requested_at,request_reason,status,decided_at,decision_reason,outcome)
 select id,customer_id,cancellation_requested_at,coalesce(cancellation_reason,'Legacy cancellation assistance'),
 case when status in ('pending','confirmed') then 'pending' else 'resolved' end,
 case when status not in ('pending','confirmed') then coalesce(cancelled_at,updated_at) end,
 case when status not in ('pending','confirmed') then cancelled_reason end,
 case when status not in ('pending','confirmed') then 'historical_'||status end
 from public.bookings where cancellation_requested_at is not null;
update public.bookings b set cancellation_request_id=r.id from public.cancellation_requests r where r.booking_id=b.id and r.status='pending';

create function private.cancellation_command(p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); role_name text; b public.bookings; request public.cancellation_requests;
 reason text; bid uuid; request_id uuid; submitted timestamptz; pct integer; received bigint; decision_name text;
begin
 select role into role_name from public.profiles where id=a and active;
 if a is null or role_name is null then raise exception 'FORBIDDEN: active account required'; end if;
 if p_action='cancel_booking' and role_name='staff' then raise exception 'FORBIDDEN: Staff must request cancellation approval'; end if;
 if p_action in ('approve_cancellation','decline_cancellation') and role_name not in ('admin','super_admin') then raise exception 'FORBIDDEN: administrator approval required'; end if;
 if p_action='request_cancellation' and role_name not in ('staff','customer') then raise exception 'FORBIDDEN: Staff or Customer request required'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or
    exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('id','reason','request_id')) or
    jsonb_typeof(p_payload->'id') is distinct from 'string' or
    jsonb_typeof(p_payload->'reason') is distinct from 'string' then raise exception 'INVALID: booking and reason required'; end if;
 reason:=nullif(trim(p_payload->>'reason'),'');
 if reason is null or length(reason)>1000 then raise exception 'INVALID: reason must contain 1 to 1000 characters'; end if;
 begin bid:=(p_payload->>'id')::uuid;
 exception when invalid_text_representation then raise exception 'INVALID: booking ID'; end;
 if p_action in ('approve_cancellation','decline_cancellation') then
  if jsonb_typeof(p_payload->'request_id') is distinct from 'string' then raise exception 'INVALID: request ID required'; end if;
  begin request_id:=(p_payload->>'request_id')::uuid;
  exception when invalid_text_representation then raise exception 'INVALID: request ID'; end;
 elsif p_payload ? 'request_id' then raise exception 'INVALID: unexpected request ID'; end if;
 perform pg_advisory_xact_lock(7281941);
 perform private.expire_table_holds();
 select * into b from public.bookings where id=bid for update;
 if not found or (role_name='customer' and b.customer_id<>a) then raise exception 'NOT_FOUND: booking'; end if;
 if b.event_id is not null then
  perform private.expire_holds(b.event_id);
  select * into b from public.bookings where id=bid for update;
 end if;
 received:=private.paid(b.id);
 if p_action='request_cancellation' then
  if b.status not in ('pending','confirmed') then raise exception 'CONFLICT: booking cannot request cancellation'; end if;
  if role_name='customer' and (received<=0 or b.starts_at<=now()) then raise exception 'INVALID: upcoming paid booking required'; end if;
  if b.cancellation_request_id is not null then return to_jsonb(b); end if;
  insert into public.cancellation_requests(booking_id,requested_by,request_reason) values(b.id,a,reason) returning * into request;
  update public.bookings set cancellation_request_id=request.id,cancellation_requested_at=request.requested_at,cancellation_reason=request.request_reason,updated_at=now() where id=b.id returning * into b;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'bookings',b.id,jsonb_build_object('request_id',request.id,'reason',reason));
  return to_jsonb(b);
 elsif p_action in ('approve_cancellation','decline_cancellation') then
  select * into request from public.cancellation_requests where id=request_id and booking_id=b.id for update;
  if not found then raise exception 'NOT_FOUND: cancellation request'; end if;
  decision_name:=case when p_action='approve_cancellation' then 'approve' else 'decline' end;
  if request.status<>'pending' then
   if request.decision=decision_name then return to_jsonb(b); end if;
   raise exception 'CONFLICT: cancellation request already decided';
  end if;
  if b.cancellation_request_id is distinct from request.id then raise exception 'CONFLICT: request is not current'; end if;
  update public.cancellation_requests set
   status=case when b.status not in ('pending','confirmed') then 'resolved' when decision_name='approve' then 'approved' else 'declined' end,
   decided_by=a,decided_at=now(),decision_reason=reason,decision=decision_name,
   outcome=case when b.hold_expired then 'hold_expired' when b.status not in ('pending','confirmed') then 'booking_'||b.status when decision_name='approve' then 'cancelled' else 'booking_unchanged' end
   where id=request.id returning * into request;
  update public.bookings set cancellation_request_id=null,updated_at=now() where id=b.id returning * into b;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'bookings',b.id,jsonb_build_object('request_id',request.id,'reason',reason,'outcome',request.outcome));
  if request.status in ('declined','resolved') then return to_jsonb(b); end if;
  submitted:=request.requested_at;
 elsif p_action='cancel_booking' then
  if b.status not in ('pending','confirmed') then raise exception 'CONFLICT: booking cannot be cancelled'; end if;
  if b.cancellation_request_id is not null then raise exception 'CONFLICT: decide the open cancellation request'; end if;
  if role_name='customer' and (received>0 or b.starts_at<=now() or exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending'))) then raise exception 'FORBIDDEN: staff assistance required'; end if;
  submitted:=now();
 else raise exception 'INVALID: cancellation action'; end if;
 -- Keep the existing Manila calendar policy and case order exactly. Only the
 -- approved request supplies its submission time; declined history never does.
 if (submitted at time zone 'Asia/Manila')::date=(b.starts_at at time zone 'Asia/Manila')::date then pct:=0;
 elsif (b.starts_at at time zone 'Asia/Manila')::date-(submitted at time zone 'Asia/Manila')::date between 1 and 3 then pct:=50;
 elsif (submitted at time zone 'Asia/Manila')::date=(b.created_at at time zone 'Asia/Manila')::date+1 and submitted<b.starts_at then pct:=100;
 else pct:=null; end if;
 update public.bookings set status='cancelled',cancelled_at=now(),cancelled_reason=reason,hold_expires_at=null,refund_percent=pct,refund_requires_review=(received>0 and pct is null),updated_at=now() where id=b.id returning * into b;
 delete from public.occupancy where booking_id=b.id;
 update public.tickets set status='void' where booking_id=b.id;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,'cancel_booking','bookings',b.id,jsonb_build_object('reason',reason,'request_id',request.id,'refund_percent',pct));
 return to_jsonb(b);
end $$;
revoke all on function private.cancellation_command(text,jsonb) from public,anon,authenticated;

-- Reuse the established authenticated command entry point and global lock order.
do $migration$
declare definition text:=pg_get_functiondef('private.command(text,jsonb)'::regprocedure); marker text:='if p_action=''create_booking'' then';
begin
 if (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 then raise exception 'Unexpected command dispatcher'; end if;
 execute replace(definition,marker,'if p_action in (''request_cancellation'',''cancel_booking'',''approve_cancellation'',''decline_cancellation'') then return private.cancellation_command(p_action,p_payload); end if; '||marker);
 definition:=pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure);
 marker:='cancellation_requested_at is not null';
 if (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 then raise exception 'Unexpected cancellation queue summary'; end if;
 execute replace(definition,marker,'cancellation_request_id is not null');
end $migration$;
