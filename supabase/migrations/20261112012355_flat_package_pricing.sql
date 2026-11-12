-- Keep old admission prices before configuring the named private dining packages.
alter table public.events add column admission_price_centavos integer check(admission_price_centavos between 0 and 100000000);
update public.events e set admission_price_centavos=p.unit_price_centavos from public.packages p where p.id=e.package_id;
alter table public.events alter column admission_price_centavos set not null;
create function private.initialize_event_admission() returns trigger language plpgsql set search_path='' as $$
begin
 if new.admission_price_centavos is null then select unit_price_centavos into new.admission_price_centavos from public.packages where id=new.package_id; end if;
 return new;
end $$;
create trigger initialize_event_admission before insert on public.events for each row execute function private.initialize_event_admission();

alter table public.packages
 add column pricing_model text not null default 'per_guest' check(pricing_model in ('per_guest','flat')),
 add column full_price_centavos integer check(full_price_centavos between 0 and 100000000),
 add column included_guests integer check(included_guests between 1 and 1000),
 add column extra_guest_price_centavos integer not null default 100000 check(extra_guest_price_centavos=100000),
 add constraint flat_package_terms check(pricing_model<>'flat' or (full_price_centavos is not null and included_guests is not null));
-- Saved terms keep existing bookings independent of subsequent catalog changes.
alter table public.bookings
 add column pricing_model text not null default 'per_guest' check(pricing_model in ('per_guest','flat')),
 add column full_price_centavos integer,
 add column included_guests integer,
 add column extra_guest_price_centavos integer,
 add column extra_guest_count integer not null default 0 check(extra_guest_count>=0),
 add column pricing_min_guests integer not null default 1,
 add column pricing_max_guests integer not null default 1000;
update public.bookings b set pricing_min_guests=case when b.kind='package' then p.min_guests else 1 end,
 pricing_max_guests=case when b.kind='package' then p.max_guests else 1000 end from public.packages p where p.id=b.package_id;
update public.packages set pricing_model='flat',
 full_price_centavos=case title when 'Season Tasting' then 1000000 when 'Chef''s Table' then 2000000 when 'Private Celebration' then 3000000 end,
 included_guests=case title when 'Season Tasting' then 30 when 'Chef''s Table' then 12 when 'Private Celebration' then 40 end
 where title in ('Season Tasting','Chef''s Table','Private Celebration');

-- The optional clock argument is private, enabling deterministic Manila-midnight tests.
create function private.package_date_allowed(p_start timestamptz,p_now timestamptz default now()) returns boolean
language sql immutable set search_path='' as $$ select (p_start at time zone 'Asia/Manila')::date>(p_now at time zone 'Asia/Manila')::date $$;

create function private.booking_quote(p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a uuid:=auth.uid(); r text:=private.current_role(); b public.bookings; pk public.packages; ev public.events; rs public.resources;
 k text:=p_payload->>'kind'; n integer:=(p_payload->>'guests')::integer; st timestamptz:=(p_payload->>'starts_at')::timestamptz;
 model text:='per_guest'; rate integer:=0; full_price integer; included integer; extra_price integer; extras integer:=0;
 minimum integer:=1; maximum integer:=1000; total bigint; saved boolean:=p_payload ? 'id';
begin
 if a is null or r is null then raise exception 'FORBIDDEN: active account required'; end if;
 if saved then
  select * into b from public.bookings where id=(p_payload->>'id')::uuid;
  if not found or (r='customer' and b.customer_id<>a) then raise exception 'NOT_FOUND: booking'; end if;
  k:=b.kind; n:=coalesce(n,b.guests); st:=coalesce(st,b.starts_at);
  model:=b.pricing_model; rate:=b.unit_price_centavos; full_price:=b.full_price_centavos; included:=b.included_guests; extra_price:=b.extra_guest_price_centavos;
  minimum:=b.pricing_min_guests; maximum:=b.pricing_max_guests;
 else
  if k='event' then
   select * into ev from public.events where id=(p_payload->>'event_id')::uuid and published and not archived;
   if not found then raise exception 'INVALID: published event required'; end if;
   rate:=ev.admission_price_centavos; st:=ev.starts_at;
  elsif k='package' then
   select * into pk from public.packages where id=(p_payload->>'package_id')::uuid and published and not archived;
   if not found then raise exception 'INVALID: published package required'; end if;
   model:=pk.pricing_model; rate:=pk.unit_price_centavos; full_price:=pk.full_price_centavos; included:=pk.included_guests; extra_price:=pk.extra_guest_price_centavos;
   minimum:=pk.min_guests; maximum:=pk.max_guests;
  elsif k<>'table' or k is null then raise exception 'INVALID: booking kind'; end if;
 end if;
 if n is null or n<1 or n>1000 then raise exception 'INVALID: guests'; end if;
 if k='package' then
  if r='customer' and (not saved or st is distinct from b.starts_at) and not coalesce(private.package_date_allowed(st),false) then raise exception 'INVALID: private packages require a date after today in Asia/Manila'; end if;
  if model='flat' then minimum:=included; maximum:=1000; extras:=n-included; end if;
  if n<minimum or n>maximum then raise exception 'INVALID: package guest bounds'; end if;
 end if;
 if k in ('table','package') then
  select * into rs from public.resources where id=coalesce((p_payload->>'resource_id')::uuid,b.resource_id) and active and not archived;
  if not found or n>rs.capacity or (k='package' and model='flat' and rs.kind<>'private_room') then raise exception 'INVALID: resource unavailable or guest count exceeds capacity'; end if;
 end if;
 total:=case when model='flat' then full_price::bigint+extras::bigint*extra_price else rate::bigint*n end;
 if total>1000000000 then raise exception 'INVALID: booking total exceeds supported amount'; end if;
 return jsonb_build_object('pricing_model',model,'unit_price_centavos',rate,'full_price_centavos',full_price,'included_guests',included,'extra_guest_price_centavos',extra_price,'extra_guest_count',extras,'pricing_min_guests',minimum,'pricing_max_guests',maximum,'guests',n,'total_centavos',total);
end $$;
create function public.booking_quote(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.booking_quote(p_payload) $$;
revoke all on function private.booking_quote(jsonb),public.booking_quote(jsonb),private.package_date_allowed(timestamptz,timestamptz),private.initialize_event_admission() from public,anon,authenticated;
grant execute on function private.booking_quote(jsonb),public.booking_quote(jsonb) to authenticated;

-- Transform only pricing fragments; keep the existing ownership, audit, lifecycle,
-- idempotency, occupancy, and payment gates intact. Fail closed on source drift.
do $migration$
declare definition text:=replace(pg_get_functiondef('private.command(text,jsonb)'::regprocedure),E'\r\n',E'\n'); change record;
begin
 for change in select * from (values
 ($old$if p_action='create_booking' then$old$,$new$if p_action='create_booking' then
  if p_payload ? 'id' then raise exception 'INVALID: id is only allowed when editing a booking'; end if;$new$),
 ($old$result jsonb; bid uuid;$old$,$new$quote jsonb; result jsonb; bid uuid;$new$),
 ($old$if not found or n<pk.min_guests or n>pk.max_guests then raise exception 'INVALID: package guest bounds or unpublished package'; end if;
   price:=pk.unit_price_centavos; title:=pk.title;$old$,$new$if not found then raise exception 'INVALID: unpublished package'; end if;
   price:=case when eid is not null then ev.admission_price_centavos else pk.unit_price_centavos end; title:=pk.title;$new$),
 ($old$if price::bigint*n>1000000000 then raise exception 'INVALID: booking total exceeds supported amount'; end if;
  insert into public.bookings$old$,$new$quote:=private.booking_quote(p_payload);
  insert into public.bookings$new$),
 ($old$hold_expires_at,idempotency_key)
  values($old$,$new$hold_expires_at,idempotency_key,pricing_model,full_price_centavos,included_guests,extra_guest_price_centavos,extra_guest_count,pricing_min_guests,pricing_max_guests)
  values($new$),
 ($old$state,title,price,(price::bigint*n)::integer,case when eid is not null and price>0 then now()+interval '30 minutes' end,key)$old$,$new$state,title,price,(quote->>'total_centavos')::integer,case when eid is not null and price>0 then now()+interval '30 minutes' end,key,quote->>'pricing_model',(quote->>'full_price_centavos')::integer,(quote->>'included_guests')::integer,(quote->>'extra_guest_price_centavos')::integer,(quote->>'extra_guest_count')::integer,(quote->>'pricing_min_guests')::integer,(quote->>'pricing_max_guests')::integer)$new$),
 ($old$if not found or n<pk.min_guests or n>pk.max_guests then raise exception 'INVALID: package guest bounds'; end if; price:=pk.unit_price_centavos; title:=pk.title;$old$,$new$if not found then raise exception 'INVALID: package unavailable'; end if;$new$),
 ($old$if price::bigint*n>1000000000 then raise exception 'INVALID: booking total exceeds supported amount'; end if;
  delete from public.occupancy$old$,$new$quote:=private.booking_quote(p_payload);
  delete from public.occupancy$new$),
 ($old$total_centavos=(price::bigint*n)::integer,notes=$old$,$new$total_centavos=(quote->>'total_centavos')::integer,extra_guest_count=(quote->>'extra_guest_count')::integer,notes=$new$)
 ) as changes(marker,replacement) loop
  if (length(definition)-length(replace(definition,change.marker,'')))/length(change.marker)<>1 then raise exception 'Unexpected command pricing fragment: %',change.marker; end if;
  definition:=replace(definition,change.marker,change.replacement);
 end loop;
 execute definition;
end $migration$;

-- Booking pricing terms are snapshots, so catalog bounds no longer govern saved
-- bookings. Resource reductions continue to be blocked for active occupancy.
do $migration$
declare definition text:=pg_get_functiondef('private.catalog_guard()'::regprocedure); marker text:=$old$if exists(select 1 from public.bookings where package_id=new.id and status in ('pending','confirmed') and (guests<new.min_guests or guests>new.max_guests)) then raise exception 'CONFLICT: package bounds invalidate reservations'; end if;$old$;
begin
 if position(marker in definition)=0 then raise exception 'Unexpected catalog pricing guard'; end if;
 execute replace(definition,marker,'null; -- Saved booking pricing terms are independent of catalog bounds.');
end $migration$;

do $migration$
declare definition text:=replace(pg_get_functiondef('private.read_data(text,jsonb)'::regprocedure),E'\r\n',E'\n'); marker text;
begin
 marker:=$old$if p_action='summary' then$old$;
 if position(marker in definition)=0 then raise exception 'Unexpected summary function'; end if;
 definition:=replace(definition,marker,$new$if p_action='summary' then
  if p_payload ? 'kind' and p_payload->>'kind' not in ('table','package','event') then raise exception 'INVALID: booking kind'; end if;$new$);
 definition:=replace(definition,'from public.bookings where (r in','from public.bookings where (not (p_payload ? ''kind'') or kind=p_payload->>''kind'') and (r in');
 definition:=replace(definition,'from public.bookings where status in','from public.bookings where (not (p_payload ? ''kind'') or kind=p_payload->>''kind'') and status in');
 definition:=replace(definition,'where t.status=''valid'' and','where (not (p_payload ? ''kind'') or b.kind=p_payload->>''kind'') and t.status=''valid'' and');
 definition:=replace(definition,'from public.bookings where cancellation_requested_at','from public.bookings where (not (p_payload ? ''kind'') or kind=p_payload->>''kind'') and cancellation_requested_at');
 execute definition;
end $migration$;
-- Keep admission pricing independent when operators explicitly configure an event.
do $migration$
declare definition text:=replace(pg_get_functiondef('private.command(text,jsonb)'::regprocedure),E'\r\n',E'\n'); change record;
begin
 for change in select * from (values
 ($old$insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,published,archived) values(eid,pk.id,rid,p_payload->>'title',coalesce(p_payload->>'venue',''),st,en,n,coalesce((p_payload->>'published')::boolean,false),coalesce((p_payload->>'archived')::boolean,false))$old$,
 $new$insert into public.events(id,package_id,resource_id,title,venue,starts_at,ends_at,capacity,published,archived,admission_price_centavos) values(eid,pk.id,rid,p_payload->>'title',coalesce(p_payload->>'venue',''),st,en,n,coalesce((p_payload->>'published')::boolean,false),coalesce((p_payload->>'archived')::boolean,false),coalesce((p_payload->>'admission_price_centavos')::integer,ev.admission_price_centavos,pk.unit_price_centavos))$new$),
 ($old$capacity=excluded.capacity,published=excluded.published,archived=excluded.archived,updated_at=now() returning * into ev;$old$,
 $new$capacity=excluded.capacity,published=excluded.published,archived=excluded.archived,admission_price_centavos=excluded.admission_price_centavos,updated_at=now() returning * into ev;$new$)
 ) as changes(marker,replacement) loop
 if (length(definition)-length(replace(definition,change.marker,'')))/length(change.marker)<>1 then raise exception 'Unexpected event admission fragment: %',change.marker; end if;
 definition:=replace(definition,change.marker,change.replacement);
 end loop;
 execute definition;
end $migration$;
