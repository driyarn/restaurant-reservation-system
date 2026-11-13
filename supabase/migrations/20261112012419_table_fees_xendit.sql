-- Every source transformation is normalized and requires exactly one match.
-- The helper is session-local and is removed after the migration.
create function pg_temp.table_payment_replace(definition text, marker text, replacement text)
returns text language plpgsql as $guard$
declare matches integer;
begin
 definition:=replace(definition,E'\r\n',E'\n');
 marker:=replace(marker,E'\r\n',E'\n');
 replacement:=replace(replacement,E'\r\n',E'\n');
 if length(marker)=0 then raise exception 'Unexpected empty payment migration fragment'; end if;
 matches:=(length(definition)-length(replace(definition,marker,'')))/length(marker);
 if matches<>1 then raise exception 'Unexpected payment migration fragment (expected 1, found %): %',matches,marker; end if;
 return replace(definition,marker,replacement);
end $guard$;

-- Existing tables keep their totals and confirmation rules. Only the booking
-- command sets this snapshot for new table reservations.
alter table public.bookings add column table_fee_required boolean not null default false;
alter table public.payments drop constraint payments_method_check;
alter table public.payments add constraint payments_method_check check(method in ('cash','paymongo','xendit'));
alter table public.refunds drop constraint refunds_method_check;
alter table public.refunds add constraint refunds_method_check check(method in ('cash','paymongo','xendit'));
drop index public.one_active_checkout;
create unique index one_active_checkout on public.payments(booking_id) where method in ('paymongo','xendit') and status in ('creating','pending');
alter table public.payments add column creation_claimed_at timestamptz;

-- All callers hold the same transaction advisory lock before row locks.
create function private.expire_table_holds() returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(7281941);
 with expired as (
  update public.bookings set status='cancelled',cancelled_at=now(),hold_expired=true,hold_expires_at=null,updated_at=now()
  where kind='table' and table_fee_required and status='pending' and hold_expires_at<=now() returning id
 ) delete from public.occupancy where booking_id in (select id from expired);
end $$;

-- The same eligibility decision serves manual confirmation, cash and callback
-- settlement. Receipt recording and confirmation remain in one transaction.
create function private.confirm_paid_table(p_booking uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare b public.bookings; rs public.resources;
begin
 perform pg_advisory_xact_lock(7281941);
 perform private.expire_table_holds();
 select * into b from public.bookings where id=p_booking for update;
 if not found or b.kind<>'table' or not b.table_fee_required then return false; end if;
 if b.reconciliation_required or private.paid(b.id)<b.total_centavos or b.starts_at<=now()
  or b.status='completed' or (b.status='cancelled' and not b.hold_expired) then return false; end if;
 select * into rs from public.resources where id=b.resource_id for update;
 if not found or not rs.active or rs.archived or rs.capacity<b.guests then return false; end if;
 if exists(select 1 from public.occupancy where resource_id=b.resource_id and booking_id is distinct from b.id
  and tstzrange(starts_at,ends_at,'[)') && tstzrange(b.starts_at,b.ends_at,'[)')) then return false; end if;
 insert into public.occupancy(resource_id,booking_id,starts_at,ends_at) values(b.resource_id,b.id,b.starts_at,b.ends_at)
 on conflict(booking_id) do nothing;
 update public.bookings set status='confirmed',hold_expires_at=null,hold_expired=false,cancelled_at=null,updated_at=now() where id=b.id;
 return true;
end $$;
revoke all on function private.expire_table_holds(),private.confirm_paid_table(uuid) from public,anon,authenticated;

do $migration$
declare definition text:=replace(pg_get_functiondef('private.booking_quote(jsonb)'::regprocedure),E'\r\n',E'\n'); marker text;
begin
 marker:='if total>1000000000 then';
 execute pg_temp.table_payment_replace(definition,marker,'if k=''table'' then total:=case when saved then b.total_centavos else 50000 end; end if; '||marker);
end $migration$;

do $migration$
declare definition text:=replace(pg_get_functiondef('private.command(text,jsonb)'::regprocedure),E'\r\n',E'\n'); change record;
begin
 for change in select * from (values
 ('perform pg_advisory_xact_lock(7281941);','perform pg_advisory_xact_lock(7281941); perform private.expire_table_holds();'),
 ('hold_expires_at,idempotency_key,pricing_model','hold_expires_at,idempotency_key,table_fee_required,pricing_model'),
 ($o$case when eid is not null and price>0 then now()+interval '30 minutes' end,key,quote->>'pricing_model'$o$,
  $n$case when (eid is not null and price>0) or p_payload->>'kind'='table' then now()+interval '30 minutes' end,key,p_payload->>'kind'='table',quote->>'pricing_model'$n$),
 ($o$if p_action='complete_booking' and received<b.total_centavos$o$,
  $n$if p_action='confirm_booking' and b.table_fee_required then
   if not private.confirm_paid_table(b.id) then raise exception 'CONFLICT: table needs full payment and available occupancy'; end if;
   select * into b from public.bookings where id=b.id; return to_jsonb(b);
  end if;
  if p_action='complete_booking' and received<b.total_centavos$n$),
 ($o$if b.kind='event' and received+n>=b.total_centavos then$o$,
  $n$if b.table_fee_required and received+n>=b.total_centavos and not private.confirm_paid_table(b.id) then raise exception 'CONFLICT: table cannot be confirmed'; end if;
  if b.kind='event' and received+n>=b.total_centavos then$n$),
 ($o$values(b.id,b.total_centavos-received,'paymongo','creating',p_payload->>'idempotency_key',now()+interval '30 minutes',a)$o$,
  $n$values(b.id,b.total_centavos-received,'xendit','creating',p_payload->>'idempotency_key',coalesce(b.hold_expires_at,now()+interval '30 minutes'),a)$n$),
 ($o$insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,expires_at,created_by)$o$,
  $n$if b.hold_expires_at<now()+interval '11 minutes' then raise exception 'CONFLICT: less than eleven minutes remain in this hold; use cash or let the hold expire'; end if;
  insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,expires_at,created_by)$n$),
 ($o$or pay.method='paymongo' then raise exception 'FORBIDDEN: online refund$o$,
  $n$or pay.method in ('paymongo','xendit') then raise exception 'FORBIDDEN: online refund$n$)
 ) as changes(marker,replacement) loop
 definition:=pg_temp.table_payment_replace(definition,change.marker,change.replacement);
 end loop;
 execute definition;
end $migration$;

do $migration$
declare definition text:=pg_get_functiondef('private.availability(jsonb)'::regprocedure);
begin
 execute pg_temp.table_payment_replace(definition,'perform pg_advisory_xact_lock(7281941);','perform pg_advisory_xact_lock(7281941); perform private.expire_table_holds();');
end $migration$;

do $migration$
declare definition text:=replace(pg_get_functiondef('private.provider_payment(jsonb)'::regprocedure),E'\r\n',E'\n');
begin
 definition:=pg_temp.table_payment_replace(definition,$o$values(b.id,pay.amount_centavos,'paymongo','paid'$o$,$n$values(b.id,pay.amount_centavos,pay.method,'paid'$n$);
 definition:=pg_temp.table_payment_replace(definition,$o$if b.kind='event' and not extra then$o$,$n$if b.table_fee_required and not extra then
  extra:=not private.confirm_paid_table(b.id);
 elsif b.kind='event' and not extra then$n$);
 execute definition;
end $migration$;

do $migration$
declare definition text:=pg_get_functiondef('private.provider_refund(jsonb)'::regprocedure);
begin
 definition:=pg_temp.table_payment_replace(definition,$o$pay.method<>'paymongo'$o$,$n$pay.method not in ('paymongo','xendit')$n$);
 definition:=pg_temp.table_payment_replace(definition,$o$values(pay.id,b.id,n,'paymongo',$o$,$n$values(pay.id,b.id,n,pay.method,$n$);
 execute definition;
end $migration$;

-- Claim creation exactly once locally. Xendit documents no create-session
-- idempotency contract: a timeout must not lead to another remote POST.
create function public.claim_provider_checkout(p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pay public.payments; b public.bookings;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 select * into pay from public.payments where id=(p_payload->>'payment_id')::uuid for update;
 if not found or pay.method<>'xendit' or pay.status<>'creating' or pay.booking_id is distinct from (p_payload->>'booking_id')::uuid then raise exception 'CONFLICT: checkout state'; end if;
 if pay.creation_claimed_at is not null then raise exception 'CONFLICT: checkout creation needs administrator reconciliation'; end if;
 select * into b from public.bookings where id=pay.booking_id for update;
 if b.status not in ('pending','confirmed') or b.reconciliation_required or b.total_centavos-private.paid(b.id)<>pay.amount_centavos
  or (b.hold_expires_at is not null and b.hold_expires_at<=now()) then raise exception 'CONFLICT: booking no longer payable'; end if;
 if pay.expires_at<now()+interval '11 minutes' then raise exception 'CONFLICT: less than eleven minutes remain in this hold'; end if;
 update public.payments set creation_claimed_at=now() where id=pay.id returning * into pay;
 return to_jsonb(pay);
end $$;
revoke all on function public.claim_provider_checkout(jsonb) from public,anon,authenticated;
grant execute on function public.claim_provider_checkout(jsonb) to service_role;

do $migration$
declare definition text:=pg_get_functiondef('private.checkout_result(text,jsonb)'::regprocedure);
begin
 definition:=pg_temp.table_payment_replace(definition,$o$pay.method<>'paymongo'$o$,$n$pay.method not in ('paymongo','xendit')$n$);
 definition:=pg_temp.table_payment_replace(definition,$o$coalesce(p_payload->>'checkout_url','') !~ '^https://checkout\.paymongo\.com/'$o$,
 $n$(case when pay.method='paymongo' then coalesce(p_payload->>'checkout_url','') !~ '^https://checkout\.paymongo\.com/' else coalesce(p_payload->>'checkout_url','') !~ '^https://(xen\.to|dev\.xen\.to|checkout\.xendit\.co|checkout-staging\.xendit\.co)/' end)$n$);
 execute definition;
end $migration$;

drop function pg_temp.table_payment_replace(text,text,text);
