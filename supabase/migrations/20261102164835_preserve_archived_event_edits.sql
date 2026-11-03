-- Preserve historical archived events when administrators correct metadata.
create or replace function private.command(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a uuid:=auth.uid(); r text; b public.bookings; pk public.packages; ev public.events; rs public.resources; pay public.payments; tk public.tickets; pr public.profiles;
 result jsonb; bid uuid; eid uuid; rid uuid; pid uuid; cust uuid; n integer; price integer; title text; st timestamptz; en timestamptz; used integer; received bigint; returned bigint; pct integer; reason text; key text; state text;
begin
 select role into r from public.profiles where id=a and active;
 if a is null or r is null then raise exception 'FORBIDDEN: active account required'; end if;
 -- A single transaction lock gives every booking, event, payment and role mutation
 -- the same lock order. Resource exclusion is an independent database backstop.
 perform pg_advisory_xact_lock(7281941);
 reason:=nullif(trim(p_payload->>'reason'),'');
 if p_action='create_booking' then
  key:=p_payload->>'idempotency_key';
  select * into b from public.bookings where created_by=a and idempotency_key=key;
  if found then return to_jsonb(b); end if;
  cust:=case when r='customer' then a else (p_payload->>'customer_id')::uuid end;
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=cust and p.active and (r='customer' or p.role='customer') and not coalesce(u.is_anonymous,false)) then raise exception 'INVALID: select an active registered customer'; end if;
  n:=(p_payload->>'guests')::integer;
  if n is null or n<1 or n>1000 then raise exception 'INVALID: guests'; end if;
  state:='pending'; price:=0; title:='Table reservation';
  if p_payload->>'kind'='event' then
   eid:=(p_payload->>'event_id')::uuid;
   select * into ev from public.events where id=eid and published and not archived for update;
   if not found then raise exception 'INVALID: published event required'; end if;
   perform private.expire_holds(eid);
   select coalesce(sum(guests),0) into used from public.bookings where event_id=eid and status in ('pending','confirmed','completed');
   if used+n>ev.capacity then raise exception 'CONFLICT: event capacity exceeded'; end if;
   pid:=ev.package_id; st:=ev.starts_at; en:=ev.ends_at;
  elsif p_payload->>'kind' in ('table','package') then
   rid:=(p_payload->>'resource_id')::uuid;
   select * into rs from public.resources where id=rid and active and not archived for update;
   if not found or n>rs.capacity then raise exception 'INVALID: resource unavailable or guest count exceeds capacity'; end if;
   st:=(p_payload->>'starts_at')::timestamptz;
   if p_payload->>'kind'='package' then pid:=(p_payload->>'package_id')::uuid;
   else en:=coalesce((p_payload->>'ends_at')::timestamptz,st+interval '2 hours'); end if;
  else raise exception 'INVALID: booking kind'; end if;
  if pid is not null then
   select * into pk from public.packages where id=pid and published and not archived;
   if not found or n<pk.min_guests or n>pk.max_guests then raise exception 'INVALID: package guest bounds or unpublished package'; end if;
   price:=pk.unit_price_centavos; title:=pk.title;
   if eid is null then en:=st+make_interval(mins=>pk.duration_minutes); end if;
   if eid is not null and price=0 then state:='confirmed'; end if;
  end if;
  if st is null or en is null or st<=now() or en<=st or en>st+interval '24 hours' then raise exception 'INVALID: future date and valid range required'; end if;
  if price::bigint*n>1000000000 then raise exception 'INVALID: booking total exceeds supported amount'; end if;
  insert into public.bookings(customer_id,created_by,source,kind,package_id,event_id,resource_id,starts_at,ends_at,guests,notes,status,package_title,unit_price_centavos,total_centavos,hold_expires_at,idempotency_key)
  values(cust,a,case when r='customer' then 'customer' else 'pos' end,p_payload->>'kind',pid,eid,rid,st,en,n,coalesce(p_payload->>'notes',''),state,title,price,(price::bigint*n)::integer,case when eid is not null and price>0 then now()+interval '30 minutes' end,key) returning * into b;
  if rid is not null then insert into public.occupancy(resource_id,booking_id,starts_at,ends_at) values(rid,b.id,st,en); end if;
  perform private.issue_tickets(b.id);
  return to_jsonb(b);
 elsif p_action='update_user' then
  if r<>'admin' or reason is null then raise exception 'FORBIDDEN: admin and audit reason required'; end if;
  select * into pr from public.profiles where id=(p_payload->>'id')::uuid for update;
  if not found then raise exception 'NOT_FOUND: user'; end if;
  if pr.role='admin' and pr.active and (coalesce(p_payload->>'role',pr.role)<>'admin' or not coalesce((p_payload->>'active')::boolean,pr.active)) and (select count(*) from public.profiles where role='admin' and active)<=1 then raise exception 'CONFLICT: final active admin'; end if;
  update public.profiles set role=coalesce(p_payload->>'role',role),active=coalesce((p_payload->>'active')::boolean,active),updated_at=now() where id=pr.id returning to_jsonb(profiles.*) into result;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'profiles',pr.id,jsonb_build_object('reason',reason)); return result;
 elsif p_action='upsert_event' then
  if r<>'admin' then raise exception 'FORBIDDEN: admin required'; end if;
  eid:=coalesce((p_payload->>'id')::uuid,gen_random_uuid());
  select * into ev from public.events where id=eid for update;
  -- Archived events are historical: administrators can correct metadata without
  -- revalidating old dates, reopening sales, or recreating resource occupancy.
  if found and ev.archived then
   if (p_payload ? 'package_id' and ev.package_id is distinct from (p_payload->>'package_id')::uuid)
    or (p_payload ? 'resource_id' and ev.resource_id is distinct from (p_payload->>'resource_id')::uuid)
    or (p_payload ? 'starts_at' and ev.starts_at is distinct from (p_payload->>'starts_at')::timestamptz)
    or (p_payload ? 'ends_at' and ev.ends_at is distinct from (p_payload->>'ends_at')::timestamptz)
    or (p_payload ? 'published' and ev.published is distinct from (p_payload->>'published')::boolean)
    or (p_payload ? 'archived' and (p_payload->>'archived')::boolean is distinct from true)
   then raise exception 'CONFLICT: archived event schedule and associations are preserved'; end if;
   n:=coalesce((p_payload->>'capacity')::integer,ev.capacity);
   if n<(select coalesce(sum(guests),0) from public.bookings where event_id=eid and status in ('pending','confirmed','completed') and (hold_expires_at is null or hold_expires_at>now())) then raise exception 'CONFLICT: capacity below reservations'; end if;
   update public.events set title=coalesce(p_payload->>'title',title),venue=coalesce(p_payload->>'venue',venue),capacity=n,updated_at=now() where id=eid returning * into ev;
   return to_jsonb(ev);
  end if;
  if found and exists(select 1 from public.bookings where event_id=eid and status in ('pending','confirmed','completed')) and (ev.package_id is distinct from (p_payload->>'package_id')::uuid or ev.starts_at is distinct from (p_payload->>'starts_at')::timestamptz or ev.ends_at is distinct from (p_payload->>'ends_at')::timestamptz or not coalesce((p_payload->>'published')::boolean,false) or coalesce((p_payload->>'archived')::boolean,false)) then raise exception 'CONFLICT: event with registrations cannot move or unpublish'; end if;
  n:=(p_payload->>'capacity')::integer;
  if n<(select coalesce(sum(guests),0) from public.bookings where event_id=eid and status in ('pending','confirmed','completed') and (hold_expires_at is null or hold_expires_at>now())) then raise exception 'CONFLICT: capacity below reservations'; end if;
  select * into pk from public.packages where id=(p_payload->>'package_id')::uuid and not archived;
  if not found then raise exception 'INVALID: package'; end if;
  st:=(p_payload->>'starts_at')::timestamptz; en:=(p_payload->>'ends_at')::timestamptz; rid:=(p_payload->>'resource_id')::uuid;
  if st<=now() or en<=st then raise exception 'INVALID: future event date range'; end if;
  if rid is not null and not exists(select 1 from public.resources where id=rid and active and not archived and capacity>=n) then raise exception 'INVALID: event resource capacity'; end if;
  insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,published,archived) values(eid,pk.id,rid,p_payload->>'title',coalesce(p_payload->>'venue',''),st,en,n,coalesce((p_payload->>'published')::boolean,false),coalesce((p_payload->>'archived')::boolean,false)) on conflict(id) do update set package_id=excluded.package_id,resource_id=excluded.resource_id,title=excluded.title,venue=excluded.venue,starts_at=excluded.starts_at,ends_at=excluded.ends_at,capacity=excluded.capacity,published=excluded.published,archived=excluded.archived,updated_at=now() returning * into ev;
  delete from public.occupancy where event_id=eid;
  if ev.published and not ev.archived and rid is not null then insert into public.occupancy(resource_id,event_id,starts_at,ends_at) values(rid,eid,st,en); end if;
  return to_jsonb(ev);
 elsif p_action='archive_record' then
  if r<>'admin' then raise exception 'FORBIDDEN: admin required'; end if;
  bid:=(p_payload->>'id')::uuid;
  if p_payload->>'table'='packages' then update public.packages set archived=true,published=false where id=bid returning to_jsonb(packages.*) into result;
  elsif p_payload->>'table'='resources' then update public.resources set archived=true,active=false where id=bid returning to_jsonb(resources.*) into result;
  elsif p_payload->>'table'='events' then
   if exists(select 1 from public.bookings where event_id=bid and status in ('pending','confirmed')) then raise exception 'CONFLICT: event has active bookings'; end if;
   update public.events set archived=true,published=false where id=bid returning to_jsonb(events.*) into result; delete from public.occupancy where event_id=bid;
  else raise exception 'INVALID: archive table'; end if;
  if result is null then raise exception 'NOT_FOUND: record'; end if; return result;
 elsif p_action='check_in_ticket' then
  if r not in ('staff','admin') then raise exception 'FORBIDDEN: staff required'; end if;
  select * into tk from public.tickets where code=(p_payload->>'code')::uuid for update;
  if not found then raise exception 'NOT_FOUND: ticket'; end if;
  select * into b from public.bookings where id=tk.booking_id for update;
  if tk.event_id is distinct from (p_payload->>'event_id')::uuid then raise exception 'INVALID: ticket event mismatch'; end if;
  if tk.status<>'valid' or b.status<>'confirmed' or b.reconciliation_required or private.paid(b.id)<b.total_centavos then raise exception 'CONFLICT: ticket already used, void, or booking not fully paid'; end if;
  update public.tickets set status='used',checked_in_at=now(),checked_in_by=a where id=tk.id returning to_jsonb(tickets.*) into result; return result;
 end if;

 -- Remaining commands all operate on one owned booking.
 if p_action in ('finish_checkout_attempt','release_checkout_attempt','record_refund') then
  select * into pay from public.payments where id=(p_payload->>'payment_id')::uuid for update;
  if not found then raise exception 'NOT_FOUND: payment'; end if; bid:=pay.booking_id;
 else bid:=coalesce((p_payload->>'booking_id')::uuid,(p_payload->>'id')::uuid); end if;
 select * into b from public.bookings where id=bid for update;
 if not found or (r='customer' and b.customer_id<>a) then raise exception 'NOT_FOUND: booking'; end if;
 received:=private.paid(b.id);
 if p_action='update_booking' then
  if exists(select 1 from public.tickets where booking_id=b.id and status='used') then raise exception 'CONFLICT: booking already admitted'; end if;
  if b.status not in ('pending','confirmed') or b.starts_at<=now() or received>0 or exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending')) then raise exception 'CONFLICT: only upcoming unpaid bookings without active checkout can be edited'; end if;
  n:=coalesce((p_payload->>'guests')::integer,b.guests); rid:=b.resource_id; st:=b.starts_at; en:=b.ends_at;
  if b.event_id is not null then
   perform private.expire_holds(b.event_id);
   if b.hold_expires_at<=now() then raise exception 'CONFLICT: event hold expired'; end if;
   select * into ev from public.events where id=b.event_id and published and not archived for update;
   if not found then raise exception 'CONFLICT: event unavailable'; end if;
   if (select coalesce(sum(guests),0) from public.bookings where event_id=b.event_id and id<>b.id and status in ('pending','confirmed','completed'))+n>ev.capacity then raise exception 'CONFLICT: event capacity exceeded'; end if;
  else
   rid:=coalesce((p_payload->>'resource_id')::uuid,rid); st:=coalesce((p_payload->>'starts_at')::timestamptz,st); en:=st+(b.ends_at-b.starts_at);
   if not exists(select 1 from public.resources where id=rid and active and not archived and capacity>=n) then raise exception 'INVALID: resource capacity'; end if;
  end if;
  price:=b.unit_price_centavos; title:=b.package_title;
  if b.package_id is not null then
   select * into pk from public.packages where id=b.package_id and published and not archived;
   if not found or n<pk.min_guests or n>pk.max_guests then raise exception 'INVALID: package guest bounds'; end if; price:=pk.unit_price_centavos; title:=pk.title;
  end if;
  if n<1 or n>1000 or st<=now() then raise exception 'INVALID: future date and guests required'; end if;
  if price::bigint*n>1000000000 then raise exception 'INVALID: booking total exceeds supported amount'; end if;
  delete from public.occupancy where booking_id=b.id;
  if rid is not null then insert into public.occupancy(resource_id,booking_id,starts_at,ends_at) values(rid,b.id,st,en); end if;
  update public.bookings set guests=n,resource_id=rid,starts_at=st,ends_at=en,unit_price_centavos=price,package_title=title,total_centavos=(price::bigint*n)::integer,notes=coalesce(p_payload->>'notes',notes),updated_at=now() where id=b.id returning * into b;
  delete from public.tickets where booking_id=b.id and status='valid'; perform private.issue_tickets(b.id); return to_jsonb(b);
 elsif p_action='request_cancellation' then
  if r<>'customer' or b.customer_id<>a or b.status not in ('pending','confirmed') or b.starts_at<=now() or received<=0 or reason is null or length(reason)>2000 then raise exception 'INVALID: upcoming paid booking and reason required'; end if;
  update public.bookings set cancellation_requested_at=coalesce(cancellation_requested_at,now()),cancellation_reason=case when cancellation_requested_at is null then reason else cancellation_reason end,updated_at=now() where id=b.id returning * into b;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'bookings',b.id,jsonb_build_object('reason',reason)); return to_jsonb(b);
 elsif p_action='cancel_booking' then
  if b.status not in ('pending','confirmed') then raise exception 'CONFLICT: booking cannot be cancelled'; end if;
  if r='customer' and (received>0 or b.starts_at<=now() or exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending'))) then raise exception 'FORBIDDEN: staff assistance required'; end if;
  if r<>'customer' and reason is null then raise exception 'INVALID: cancellation reason required'; end if;
  st:=coalesce(b.cancellation_requested_at,now());
  if (st at time zone 'Asia/Manila')::date=(b.starts_at at time zone 'Asia/Manila')::date then pct:=0;
  elsif (b.starts_at at time zone 'Asia/Manila')::date-(st at time zone 'Asia/Manila')::date between 1 and 3 then pct:=50;
  elsif (st at time zone 'Asia/Manila')::date=(b.created_at at time zone 'Asia/Manila')::date+1 and st<b.starts_at then pct:=100;
  else pct:=null; end if;
  update public.bookings set status='cancelled',cancelled_at=now(),hold_expires_at=null,refund_percent=pct,refund_requires_review=(received>0 and pct is null),updated_at=now() where id=b.id returning * into b;
  delete from public.occupancy where booking_id=b.id; update public.tickets set status='void' where booking_id=b.id;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'bookings',b.id,jsonb_build_object('reason',reason,'refund_percent',pct)); return to_jsonb(b);
 elsif p_action in ('confirm_booking','complete_booking') then
  if r not in ('staff','admin') then raise exception 'FORBIDDEN: staff required'; end if;
  if (p_action='confirm_booking' and (b.status<>'pending' or b.kind='event')) or (p_action='complete_booking' and (b.status<>'confirmed' or b.starts_at>now())) then raise exception 'CONFLICT: invalid booking transition'; end if;
  if p_action='complete_booking' and received<b.total_centavos then raise exception 'CONFLICT: settle outstanding balance before completion'; end if;
  update public.bookings set status=case when p_action='confirm_booking' then 'confirmed' else 'completed' end,updated_at=now() where id=b.id returning * into b; return to_jsonb(b);
 elsif p_action='record_cash_payment' then
  if r not in ('staff','admin') then raise exception 'FORBIDDEN: staff required'; end if;
  select * into pay from public.payments where booking_id=b.id and idempotency_key=p_payload->>'idempotency_key'; if found then return to_jsonb(pay); end if;
  if b.status not in ('pending','confirmed') or b.reconciliation_required or (b.hold_expires_at is not null and b.hold_expires_at<=now()) then raise exception 'CONFLICT: booking not payable'; end if;
  if exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending')) then raise exception 'CONFLICT: active online checkout'; end if;
  n:=(p_payload->>'amount_centavos')::integer;
  if n is null or n<=0 or n>b.total_centavos-received then raise exception 'INVALID: payment exceeds outstanding balance'; end if;
  insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,paid_at,created_by) values(b.id,n,'cash','paid',p_payload->>'idempotency_key',now(),a) returning * into pay;
  if b.kind='event' and received+n>=b.total_centavos then update public.bookings set status='confirmed',hold_expires_at=null,updated_at=now() where id=b.id; perform private.issue_tickets(b.id); end if;
  return to_jsonb(pay);
 elsif p_action='create_checkout_attempt' then
  select * into pay from public.payments where booking_id=b.id and idempotency_key=p_payload->>'idempotency_key'; if found then return to_jsonb(pay); end if;
  if b.status not in ('pending','confirmed') or b.total_centavos<=received or b.reconciliation_required or (b.hold_expires_at is not null and b.hold_expires_at<=now()) then raise exception 'CONFLICT: booking not payable'; end if;
  if exists(select 1 from public.payments where booking_id=b.id and status in ('creating','pending')) then raise exception 'CONFLICT: active checkout already exists'; end if;
  insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,expires_at,created_by) values(b.id,b.total_centavos-received,'paymongo','creating',p_payload->>'idempotency_key',now()+interval '30 minutes',a) returning * into pay; return to_jsonb(pay);
 elsif p_action='finish_checkout_attempt' then
  raise exception 'FORBIDDEN: checkout finalization requires trusted service RPC';
 elsif p_action='release_checkout_attempt' then
  raise exception 'FORBIDDEN: checkout release requires verified provider expiry';
 elsif p_action='record_refund' then
  if r not in ('staff','admin') or pay.method='paymongo' then raise exception 'FORBIDDEN: online refund requires trusted service verification'; end if;
  select to_jsonb(refunds.*) into result from public.refunds where payment_id=pay.id and idempotency_key=p_payload->>'idempotency_key'; if found then return result; end if;
  if pay.status<>'paid' or b.status<>'cancelled' or reason is null then raise exception 'INVALID: refund needs paid cancelled booking and reason'; end if;
  if pay.method='paymongo' and nullif(p_payload->>'provider_refund_id','') is null then raise exception 'INVALID: confirmed provider refund required'; end if;
  if pay.method='paymongo' and exists(select 1 from public.refunds where provider_refund_id=p_payload->>'provider_refund_id') then select to_jsonb(refunds.*) into result from public.refunds where provider_refund_id=p_payload->>'provider_refund_id'; return result; end if;
  n:=(p_payload->>'amount_centavos')::integer;
  select coalesce(sum(amount_centavos),0) into returned from public.refunds where booking_id=b.id;
  if n is null or n<=0 or n>pay.amount_centavos-(select coalesce(sum(amount_centavos),0) from public.refunds where payment_id=pay.id) then raise exception 'INVALID: refund exceeds payment'; end if;
  if b.refund_percent is null then if r<>'admin' then raise exception 'REVIEW_REQUIRED: admin must review refund'; end if;
  elsif returned+n>floor(received*b.refund_percent/100.0) then raise exception 'INVALID: refund exceeds policy entitlement'; end if;
  insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,provider_refund_id,idempotency_key,created_by) values(pay.id,b.id,n,pay.method,reason,p_payload->>'provider_refund_id',p_payload->>'idempotency_key',a) returning to_jsonb(refunds.*) into result;
  if r='admin' and b.refund_percent is null then update public.bookings set refund_requires_review=false where id=b.id; end if;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,'bookings',b.id,jsonb_build_object('reason',reason,'amount_centavos',n)); return result;
 end if;
 raise exception 'INVALID: unknown command';
end $$;
