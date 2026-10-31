-- Schema component; combined with reads.sql in the CLI-generated migration.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;
create extension if not exists btree_gist with schema extensions;

create table public.profiles (
 id uuid primary key references auth.users(id) on delete restrict,
 display_name text not null default '' check(length(display_name)<=120), phone text not null default '' check(length(phone)<=30),
 role text not null default 'customer' check(role in ('customer','staff','admin')), active boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.packages (
 id uuid primary key default gen_random_uuid(), title text not null check(length(title) between 1 and 160), description text not null default '' check(length(description)<=5000),
 inclusions text[] not null default '{}', image_url text not null default '', unit_price_centavos integer not null check(unit_price_centavos between 0 and 100000000),
 min_guests integer not null default 1 check(min_guests>0), max_guests integer not null check(max_guests>=min_guests and max_guests<=1000),
 duration_minutes integer not null default 120 check(duration_minutes between 15 and 1440), published boolean not null default false, archived boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.resources (
 id uuid primary key default gen_random_uuid(), label text not null check(length(label) between 1 and 120), kind text not null default 'table' check(kind in ('table','private_room')),
 location text not null default '', capacity integer not null check(capacity between 1 and 1000), active boolean not null default true, archived boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.events (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.packages, resource_id uuid references public.resources,
 title text not null check(length(title) between 1 and 160), venue text not null default '', starts_at timestamptz not null, ends_at timestamptz not null,
 capacity integer not null check(capacity between 1 and 1000), published boolean not null default false, archived boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check(ends_at>starts_at)
);
create table public.bookings (
 id uuid primary key default gen_random_uuid(), customer_id uuid not null references public.profiles, created_by uuid not null references public.profiles,
 source text not null check(source in ('customer','pos')), kind text not null check(kind in ('table','event','package')),
 package_id uuid references public.packages, event_id uuid references public.events, resource_id uuid references public.resources,
 starts_at timestamptz not null, ends_at timestamptz not null, guests integer not null check(guests between 1 and 1000), notes text not null default '' check(length(notes)<=2000),
 status text not null default 'pending' check(status in ('pending','confirmed','completed','cancelled')),
 package_title text not null, unit_price_centavos integer not null check(unit_price_centavos>=0), total_centavos integer not null check(total_centavos>=0), currency text not null default 'PHP' check(currency='PHP'),
 hold_expires_at timestamptz, hold_expired boolean not null default false, cancelled_at timestamptz, cancellation_requested_at timestamptz, cancellation_reason text, refund_percent integer check(refund_percent in (0,50,100)), refund_requires_review boolean not null default false,
 reconciliation_required boolean not null default false, idempotency_key text not null check(length(idempotency_key) between 8 and 128),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(created_by,idempotency_key), check(ends_at>starts_at),
 check((kind='table' and resource_id is not null and event_id is null and package_id is null) or (kind='package' and resource_id is not null and package_id is not null and event_id is null) or (kind='event' and event_id is not null and package_id is not null and resource_id is null))
);
create table public.occupancy (
 id uuid primary key default gen_random_uuid(), resource_id uuid not null references public.resources, booking_id uuid unique references public.bookings, event_id uuid unique references public.events,
 starts_at timestamptz not null, ends_at timestamptz not null, created_at timestamptz not null default now(), check(ends_at>starts_at), check(num_nonnulls(booking_id,event_id)=1),
 exclude using gist (resource_id with =, tstzrange(starts_at,ends_at,'[)') with &&)
);
create table public.payments (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings, amount_centavos integer not null check(amount_centavos>0), currency text not null default 'PHP' check(currency='PHP'),
 method text not null check(method in ('cash','paymongo')), status text not null check(status in ('creating','pending','paid','failed')),
 idempotency_key text not null check(length(idempotency_key) between 8 and 128), provider_checkout_id text unique, provider_payment_id text unique,
 checkout_url text, expires_at timestamptz, paid_at timestamptz, reconciliation_required boolean not null default false, created_by uuid not null references public.profiles,
 created_at timestamptz not null default now(), unique(booking_id,idempotency_key)
);
create unique index one_active_checkout on public.payments(booking_id) where method='paymongo' and status in ('creating','pending');
create table public.refunds (
 id uuid primary key default gen_random_uuid(), payment_id uuid not null references public.payments, booking_id uuid not null references public.bookings,
 amount_centavos integer not null check(amount_centavos>0), method text not null check(method in ('cash','paymongo')), reason text not null check(length(reason) between 3 and 2000), provider_refund_id text unique,
 idempotency_key text not null check(length(idempotency_key) between 8 and 128), unique(payment_id,idempotency_key),
 created_by uuid not null references public.profiles, created_at timestamptz not null default now()
);
create table public.tickets (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings, event_id uuid not null references public.events,
 guest_number integer not null check(guest_number>0), code uuid not null unique default gen_random_uuid(), status text not null default 'valid' check(status in ('valid','used','void')),
 checked_in_at timestamptz, checked_in_by uuid references public.profiles, created_at timestamptz not null default now(), unique(booking_id,guest_number)
);
create table public.expenses (
 id uuid primary key default gen_random_uuid(), event_id uuid references public.events, package_id uuid references public.packages, category text not null check(length(category) between 1 and 80),
 description text not null default '' check(length(description)<=2000), amount_centavos integer not null check(amount_centavos>0), incurred_on date not null, voided boolean not null default false,
 created_by uuid not null default auth.uid() references public.profiles, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check(num_nonnulls(event_id,package_id)>0)
);
create table public.audit_log (id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles, action text not null, entity_type text not null, entity_id uuid, details jsonb not null default '{}', created_at timestamptz not null default now());
create table public.webhook_events (id uuid primary key default gen_random_uuid(), provider_event_id text not null unique, payment_id uuid not null references public.payments, processed_at timestamptz not null default now(), created_at timestamptz not null default now());

create index bookings_customer on public.bookings(customer_id);
create index bookings_event on public.bookings(event_id,status,hold_expires_at);
create index bookings_package on public.bookings(package_id);
create index bookings_resource on public.bookings(resource_id);
create index payments_booking on public.payments(booking_id);
create index refunds_booking on public.refunds(booking_id);
create index refunds_payment on public.refunds(payment_id);
create index tickets_booking on public.tickets(booking_id);
create index tickets_event on public.tickets(event_id);
create index events_package on public.events(package_id);
create index events_resource on public.events(resource_id);
create index expenses_event on public.expenses(event_id);
create index expenses_package on public.expenses(package_id);
create index audit_actor on public.audit_log(actor_id);
create index expenses_creator on public.expenses(created_by);
create index payments_creator on public.payments(created_by);
create index refunds_creator on public.refunds(created_by);
create index tickets_checker on public.tickets(checked_in_by);
create index webhooks_payment on public.webhook_events(payment_id);

create function private.current_role() returns text language sql stable security definer set search_path='' as $$ select role from public.profiles where id=auth.uid() and active $$;
create function private.new_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.profiles(id,display_name) values(new.id,left(coalesce(new.raw_user_meta_data->>'display_name',''),120)); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.new_profile();

create function private.audit_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then new.updated_at=now(); end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(auth.uid(),lower(tg_op),tg_table_name,new.id,jsonb_build_object('changed_fields',case when tg_op='INSERT' then '{}'::jsonb else (select coalesce(jsonb_object_agg(n.key,n.value),'{}') from jsonb_each(to_jsonb(new)) n where n.value is distinct from to_jsonb(old)->n.key and n.key not in ('phone','display_name')) end));
 return new;
end $$;
create function private.catalog_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(7281941);
 if tg_table_name='resources' then
  if exists(select 1 from public.bookings where resource_id=new.id and status in ('pending','confirmed') and (guests>new.capacity or not new.active or new.archived)) or exists(select 1 from public.events where resource_id=new.id and published and not archived and ends_at>now() and (capacity>new.capacity or not new.active or new.archived)) then raise exception 'CONFLICT: resource has active reservations'; end if;
 elsif tg_table_name='packages' then
  if exists(select 1 from public.bookings where package_id=new.id and status in ('pending','confirmed') and (guests<new.min_guests or guests>new.max_guests)) then raise exception 'CONFLICT: package bounds invalidate reservations'; end if;
 end if;
 return new;
end $$;
create function private.touch_updated_at() returns trigger language plpgsql set search_path='' as $$ begin new.updated_at=now(); return new; end $$;
create trigger resources_guard before update on public.resources for each row execute function private.catalog_guard();
create trigger packages_guard before update on public.packages for each row execute function private.catalog_guard();

do $$ declare t text; begin
 foreach t in array array['profiles','packages','resources','events','bookings','occupancy','payments','refunds','tickets','expenses','audit_log','webhook_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
 foreach t in array array['profiles','packages','resources','events','bookings','expenses'] loop
  execute format('create trigger audit_change after insert or update on public.%I for each row execute function private.audit_change()',t);
  execute format('create trigger touch_updated_at before update on public.%I for each row execute function private.touch_updated_at()',t);
 end loop;
end $$;

grant select on public.packages,public.events,public.resources,public.occupancy to anon,authenticated;
grant select on public.profiles,public.bookings,public.payments,public.refunds,public.tickets,public.expenses,public.audit_log,public.webhook_events to authenticated;
grant update(display_name,phone) on public.profiles to authenticated;
grant insert,update on public.packages,public.resources,public.expenses to authenticated;
create policy profile_read on public.profiles for select to authenticated using ((select private.current_role())='admin' or ((select private.current_role())='staff' and (role='customer' or id=(select auth.uid()))) or ((select private.current_role())='customer' and id=(select auth.uid())));
create policy profile_edit on public.profiles for update to authenticated using(id=(select auth.uid()) and (select private.current_role()) is not null) with check(id=(select auth.uid()) and (select private.current_role()) is not null);
create policy packages_read on public.packages for select to anon,authenticated using((published and not archived) or (select private.current_role()) in ('staff','admin'));
create policy resources_read on public.resources for select to anon,authenticated using((active and not archived) or (select private.current_role()) in ('staff','admin'));
create policy events_read on public.events for select to anon,authenticated using((published and not archived) or (select private.current_role()) in ('staff','admin'));
create policy occupancy_read on public.occupancy for select to anon,authenticated using(true);
create policy bookings_read on public.bookings for select to authenticated using((select private.current_role()) in ('staff','admin') or ((select private.current_role())='customer' and customer_id=(select auth.uid())));
create policy payments_read on public.payments for select to authenticated using(exists(select 1 from public.bookings b where b.id=booking_id));
create policy refunds_read on public.refunds for select to authenticated using(exists(select 1 from public.bookings b where b.id=booking_id));
create policy tickets_read on public.tickets for select to authenticated using(exists(select 1 from public.bookings b where b.id=booking_id));
do $$ declare t text; begin
 foreach t in array array['packages','resources','expenses'] loop
  execute format('create policy admin_insert on public.%I for insert to authenticated with check((select private.current_role())=''admin'')',t);
  execute format('create policy admin_update on public.%I for update to authenticated using((select private.current_role())=''admin'') with check((select private.current_role())=''admin'')',t);
 end loop;
 foreach t in array array['expenses','audit_log','webhook_events'] loop
  execute format('create policy admin_read on public.%I for select to authenticated using((select private.current_role())=''admin'')',t);
 end loop;
end $$;

create function private.paid(p_booking uuid) returns bigint language sql stable set search_path='' as $$ select coalesce(sum(amount_centavos),0) from public.payments where booking_id=p_booking and status='paid' and not reconciliation_required $$;
create function private.issue_tickets(p_booking uuid) returns void language sql set search_path='' as $$
 insert into public.tickets(booking_id,event_id,guest_number)
 select b.id,b.event_id,g from public.bookings b cross join lateral generate_series(1,b.guests) g
 where b.id=p_booking and b.kind='event' and b.status='confirmed' and not b.reconciliation_required and private.paid(b.id)>=b.total_centavos
 on conflict(booking_id,guest_number) do nothing
$$;
create function private.expire_holds(p_event uuid) returns void language plpgsql set search_path='' as $$
begin
 update public.bookings set status='cancelled',cancelled_at=now(),hold_expires_at=null,hold_expired=true where event_id=p_event and status='pending' and hold_expires_at<=now();
end $$;

create function private.command(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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

create function public.app_command(p_action text,p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.command(p_action,p_payload) $$;

create function private.provider_payment(p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pay public.payments; b public.bookings; ev public.events; n integer; used integer; extra boolean:=false;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 if nullif(p_payload->>'provider_event_id','') is null or nullif(p_payload->>'provider_payment_id','') is null then raise exception 'INVALID: provider identity'; end if;
 select p.* into pay from public.webhook_events w join public.payments p on p.id=w.payment_id where w.provider_event_id=p_payload->>'provider_event_id'; if found then return to_jsonb(pay); end if;
 select * into pay from public.payments where provider_payment_id=p_payload->>'provider_payment_id'; if found then return to_jsonb(pay); end if;
 select * into pay from public.payments where provider_checkout_id=p_payload->>'provider_checkout_id' for update;
 if not found then raise exception 'NOT_FOUND: provider checkout'; end if;
 if pay.booking_id is distinct from (p_payload->>'booking_id')::uuid then raise exception 'INVALID: provider booking mismatch'; end if;
 if p_payload->>'currency' is distinct from 'PHP' or (p_payload->>'amount_centavos')::integer is distinct from pay.amount_centavos then raise exception 'INVALID: provider amount or currency mismatch'; end if;
 select * into b from public.bookings where id=pay.booking_id for update;
 if pay.status='paid' then
  -- Retain an unexpected second receipt separately, for reconciliation.
  insert into public.payments(booking_id,amount_centavos,method,status,idempotency_key,provider_payment_id,paid_at,reconciliation_required,created_by) values(b.id,pay.amount_centavos,'paymongo','paid','provider:'||(p_payload->>'provider_payment_id'),p_payload->>'provider_payment_id',now(),true,pay.created_by) returning * into pay;
  extra:=true;
 else
  extra:=private.paid(b.id)+pay.amount_centavos>b.total_centavos or b.status='completed';
  update public.payments set status='paid',paid_at=now(),provider_payment_id=p_payload->>'provider_payment_id',reconciliation_required=extra where id=pay.id returning * into pay;
 end if;
 if b.kind='event' and not extra then
  select * into ev from public.events where id=b.event_id for update;
  perform private.expire_holds(b.event_id);
  select coalesce(sum(guests),0) into used from public.bookings where event_id=b.event_id and id<>b.id and status in ('pending','confirmed','completed');
  if used+b.guests>ev.capacity or ev.starts_at<=now() or not ev.published or ev.archived or (b.status='cancelled' and not b.hold_expired) then extra:=true;
  else update public.bookings set status='confirmed',hold_expires_at=null,updated_at=now() where id=b.id; end if;
 elsif b.status='cancelled' then extra:=true;
 end if;
 if extra then
  update public.payments set reconciliation_required=true where id=pay.id returning * into pay;
  -- An accidental excess receipt must not invalidate an already funded booking.
  if private.paid(b.id)<b.total_centavos or b.status='cancelled' then update public.bookings set reconciliation_required=true where id=b.id; end if;
 else perform private.issue_tickets(b.id); end if;
 insert into public.webhook_events(provider_event_id,payment_id) values(p_payload->>'provider_event_id',pay.id);
 return to_jsonb(pay);
end $$;
create function public.apply_provider_payment(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.provider_payment(p_payload) $$;

-- No accidental PUBLIC function execution, including private helpers.
revoke all on all functions in schema private from public,anon,authenticated;
revoke all on function public.app_command(text,jsonb),public.apply_provider_payment(jsonb) from public,anon,authenticated;
grant usage on schema private to anon;
grant execute on function private.current_role() to anon,authenticated;
grant execute on function private.command(text,jsonb),public.app_command(text,jsonb) to authenticated;
grant execute on function private.provider_payment(jsonb),public.apply_provider_payment(jsonb) to service_role;

create function private.checkout_result(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pay public.payments;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 if p_action='finalize' then
  select * into pay from public.payments where id=(p_payload->>'payment_id')::uuid for update;
  if not found then raise exception 'NOT_FOUND: checkout attempt'; end if;
  if pay.booking_id is distinct from (p_payload->>'booking_id')::uuid or pay.method<>'paymongo' then raise exception 'INVALID: checkout booking mismatch'; end if;
  if pay.status='pending' and pay.provider_checkout_id=p_payload->>'provider_checkout_id' then return to_jsonb(pay); end if;
  if pay.status<>'creating' or nullif(p_payload->>'provider_checkout_id','') is null or coalesce(p_payload->>'checkout_url','') !~ '^https://checkout\.paymongo\.com/' then raise exception 'INVALID: checkout state or provider result'; end if;
  update public.payments set status='pending',provider_checkout_id=p_payload->>'provider_checkout_id',checkout_url=p_payload->>'checkout_url',expires_at=coalesce((p_payload->>'expires_at')::timestamptz,expires_at) where id=pay.id returning * into pay;
 elsif p_action='release' then
  if p_payload->>'status' is distinct from 'expired' then raise exception 'INVALID: verified provider expiry required'; end if;
  select * into pay from public.payments where provider_checkout_id=p_payload->>'provider_checkout_id' for update;
  if not found then raise exception 'NOT_FOUND: checkout'; end if;
  if pay.status='paid' then raise exception 'CONFLICT: payment already received'; end if;
  update public.payments set status='failed' where id=pay.id returning * into pay;
 else raise exception 'INVALID: checkout operation'; end if;
 return to_jsonb(pay);
end $$;
create function public.finalize_provider_checkout(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.checkout_result('finalize',p_payload) $$;
create function public.release_provider_checkout(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.checkout_result('release',p_payload) $$;
revoke all on function private.checkout_result(text,jsonb),public.finalize_provider_checkout(jsonb),public.release_provider_checkout(jsonb) from public,anon,authenticated;
grant execute on function private.checkout_result(text,jsonb),public.finalize_provider_checkout(jsonb),public.release_provider_checkout(jsonb) to service_role;

create function private.provider_refund(p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pay public.payments; b public.bookings; a uuid:=(p_payload->>'actor_id')::uuid; n integer:=(p_payload->>'amount_centavos')::integer; result jsonb; received bigint; returned bigint;
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform pg_advisory_xact_lock(7281941);
 if not exists(select 1 from public.profiles where id=a and role='admin' and active) then raise exception 'FORBIDDEN: active Admin actor required'; end if;
 select * into pay from public.payments where id=(p_payload->>'payment_id')::uuid for update;
 if not found or pay.method<>'paymongo' or pay.status<>'paid' then raise exception 'INVALID: paid online receipt required'; end if;
 select * into b from public.bookings where id=pay.booking_id for update;
 if (b.status<>'cancelled' and not pay.reconciliation_required) or nullif(trim(p_payload->>'reason'),'') is null or nullif(p_payload->>'provider_refund_id','') is null then raise exception 'INVALID: confirmed refund, cancellation or excess receipt, and reason required'; end if;
 select to_jsonb(refunds.*) into result from public.refunds where payment_id=pay.id and (idempotency_key=p_payload->>'idempotency_key' or provider_refund_id=p_payload->>'provider_refund_id'); if found then return result; end if;
 received:=private.paid(b.id); select coalesce(sum(f.amount_centavos),0) into returned from public.refunds f join public.payments p on p.id=f.payment_id where f.booking_id=b.id and not p.reconciliation_required;
 if n is null or n<=0 or n>pay.amount_centavos-(select coalesce(sum(amount_centavos),0) from public.refunds where payment_id=pay.id) then raise exception 'INVALID: refund exceeds payment'; end if;
 if not pay.reconciliation_required and b.refund_percent is not null and returned+n>floor(received*b.refund_percent/100.0) then raise exception 'INVALID: refund exceeds policy entitlement'; end if;
 insert into public.refunds(payment_id,booking_id,amount_centavos,method,reason,provider_refund_id,idempotency_key,created_by) values(pay.id,b.id,n,'paymongo',p_payload->>'reason',p_payload->>'provider_refund_id',p_payload->>'idempotency_key',a) returning to_jsonb(refunds.*) into result;
 if not pay.reconciliation_required then update public.bookings set refund_requires_review=false where id=b.id; end if;
 if pay.reconciliation_required and not exists(select 1 from public.payments p where p.booking_id=b.id and p.reconciliation_required and p.status='paid' and p.amount_centavos>(select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.payment_id=p.id)) then
  update public.bookings set reconciliation_required=false,refund_requires_review=case when status='cancelled' and private.paid(b.id)=0 then false else refund_requires_review end where id=b.id;
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,'provider_refund','bookings',b.id,jsonb_build_object('reason',p_payload->>'reason','amount_centavos',n)); return result;
end $$;
create function public.finalize_provider_refund(p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$ select private.provider_refund(p_payload) $$;
revoke all on function private.provider_refund(jsonb),public.finalize_provider_refund(jsonb) from public,anon,authenticated;
grant execute on function private.provider_refund(jsonb),public.finalize_provider_refund(jsonb) to service_role;

create function private.availability(p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e record; result jsonb;
begin
 perform pg_advisory_xact_lock(7281941);
 for e in select id from public.events where published and not archived and ends_at>now() loop perform private.expire_holds(e.id); end loop;
 select jsonb_build_object(
  'events',coalesce((select jsonb_agg(jsonb_build_object('event_id',ev.id,'capacity',ev.capacity,'reserved_guests',coalesce(s.n,0),'available_guests',greatest(0,ev.capacity-coalesce(s.n,0)))) from public.events ev left join lateral (select sum(guests)::integer n from public.bookings b where b.event_id=ev.id and status in ('pending','confirmed','completed')) s on true where ev.published and not ev.archived and ev.starts_at>now() and (p_payload->>'event_id' is null or ev.id=(p_payload->>'event_id')::uuid)),'[]'::jsonb),
  'occupancy',coalesce((select jsonb_agg(jsonb_build_object('resource_id',resource_id,'starts_at',starts_at,'ends_at',ends_at)) from public.occupancy where ends_at>now() and (p_payload->>'resource_id' is null or resource_id=(p_payload->>'resource_id')::uuid)),'[]'::jsonb)
 ) into result; return result;
end $$;
create function public.availability(p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.availability(p_payload) $$;

create function private.read_data(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r text; a uuid:=auth.uid(); result jsonb; lo timestamptz; hi timestamptz; pkg uuid; evt uuid;
begin
 r:=private.current_role(); if a is null or r is null then raise exception 'FORBIDDEN: active account required'; end if;
 if p_action='summary' then
  select jsonb_build_object('bookings',(select count(*) from public.bookings where (r in ('staff','admin') or customer_id=a)),
   'upcoming',(select count(*) from public.bookings where status in ('pending','confirmed') and starts_at>now() and (r in ('staff','admin') or customer_id=a)),
   'tickets',(select count(*) from public.tickets t join public.bookings b on b.id=t.booking_id where t.status='valid' and (r in ('staff','admin') or b.customer_id=a)),
   'pending_cancellations',(select count(*) from public.bookings where cancellation_requested_at is not null and status in ('pending','confirmed') and (r in ('staff','admin') or customer_id=a))) into result;
  return result;
 end if;
 if p_action<>'accounting' or r<>'admin' then raise exception 'FORBIDDEN: admin accounting required'; end if;
 lo:=coalesce((p_payload->>'from')::date,current_date-30)::timestamp at time zone 'Asia/Manila';
 hi:=(coalesce((p_payload->>'to')::date,current_date)+1)::timestamp at time zone 'Asia/Manila';
 if hi<=lo or hi>lo+interval '367 days' then raise exception 'INVALID: reporting date range max 366 days'; end if;
 pkg:=(p_payload->>'package_id')::uuid; evt:=(p_payload->>'event_id')::uuid;
 with bs as (select * from public.bookings where (pkg is null or package_id=pkg) and (evt is null or event_id=evt)),
 ps as (select p.*,b.package_id,b.event_id,b.package_title from public.payments p join bs b on b.id=p.booking_id where p.status='paid' and p.paid_at>=lo and p.paid_at<hi),
 rf as (select f.*,b.package_id,b.event_id,b.package_title,p.reconciliation_required from public.refunds f join bs b on b.id=f.booking_id join public.payments p on p.id=f.payment_id where f.created_at>=lo and f.created_at<hi),
 ex as (select * from public.expenses where not voided and incurred_on>=(lo at time zone 'Asia/Manila')::date and incurred_on<(hi at time zone 'Asia/Manila')::date and (pkg is null or package_id=pkg or exists(select 1 from public.events where id=event_id and package_id=pkg)) and (evt is null or event_id=evt)),
 totals as (select coalesce((select sum(amount_centavos) from ps where not reconciliation_required),0)::bigint receipts_centavos, coalesce((select sum(amount_centavos) from rf where not reconciliation_required),0)::bigint refunds_centavos, coalesce((select sum(amount_centavos) from ex),0)::bigint expenses_centavos, coalesce((select sum(greatest(0,total_centavos-private.paid(id))) from bs where status in ('pending','confirmed') and (hold_expires_at is null or hold_expires_at>now()) and starts_at>=lo and starts_at<hi),0)::bigint outstanding_centavos, (coalesce((select sum(amount_centavos) from ps where reconciliation_required),0)-coalesce((select sum(amount_centavos) from rf where reconciliation_required),0))::bigint reconciliation_centavos)
 select jsonb_build_object('totals',to_jsonb(totals.*)||jsonb_build_object('net_revenue_centavos',receipts_centavos-refunds_centavos,'net_centavos',receipts_centavos-refunds_centavos-expenses_centavos),
 'receipts',coalesce((select jsonb_agg(to_jsonb(ps.*) order by paid_at desc) from ps where not reconciliation_required),'[]'::jsonb),
 'refunds',coalesce((select jsonb_agg(to_jsonb(rf.*) order by created_at desc) from rf where not reconciliation_required),'[]'::jsonb),
 'reconciliation_refunds',coalesce((select jsonb_agg(to_jsonb(rf.*) order by created_at desc) from rf where reconciliation_required),'[]'::jsonb),
 'expenses',coalesce((select jsonb_agg(to_jsonb(ex.*) order by incurred_on desc) from ex),'[]'::jsonb),
 'reconciliation',coalesce((select jsonb_agg(to_jsonb(ps.*) order by paid_at desc) from ps where reconciliation_required),'[]'::jsonb),
 'bookings',coalesce((select jsonb_agg(to_jsonb(bs.*)) from bs where starts_at>=lo and starts_at<hi),'[]'::jsonb)) into result from totals;
 return result;
end $$;
create function public.app_read(p_action text,p_payload jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$ select private.read_data(p_action,p_payload) $$;
revoke all on function private.availability(jsonb),public.availability(jsonb),private.read_data(text,jsonb),public.app_read(text,jsonb) from public,anon,authenticated;
grant execute on function private.availability(jsonb),public.availability(jsonb) to anon,authenticated;
grant execute on function private.read_data(text,jsonb),public.app_read(text,jsonb) to authenticated;
