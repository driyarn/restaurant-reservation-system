-- Guest numbers identify occupied event seats, not lifetime ticket issuance.
-- Match booking/payment command lock order before locking any booking rows.
select pg_advisory_xact_lock(7281941);

do $$
begin
  if exists (
    select 1 from public.tickets t join public.events e on e.id=t.event_id
    where t.status in ('valid','used') group by e.id,e.capacity having count(*)>e.capacity
  ) then
    raise exception 'CONFLICT: active tickets exceed event capacity; reconcile before seat migration';
  end if;
end;
$$;

alter table public.tickets drop constraint tickets_event_guest_number_key;

-- Keep every existing in-range occupied number. Repair only out-of-range or
-- duplicate occupied seats, leaving void ticket history and ticket codes intact.
with ranked as (
  select t.id,t.event_id,t.guest_number,e.capacity,
    row_number() over(partition by t.event_id,t.guest_number order by t.created_at,t.id) as occurrence
  from public.tickets t join public.events e on e.id=t.event_id
  where t.status in ('valid','used')
), preserved as (
  select * from ranked where guest_number between 1 and capacity and occurrence=1
), repair as (
  select id,event_id,row_number() over(partition by event_id order by guest_number,id) as position
  from ranked where not (guest_number between 1 and capacity and occurrence=1)
), available as (
  select e.id as event_id,g as guest_number,
    row_number() over(partition by e.id order by g) as position
  from public.events e cross join lateral generate_series(1,e.capacity) as g
  where exists(select 1 from repair r where r.event_id=e.id)
    and not exists(select 1 from preserved p where p.event_id=e.id and p.guest_number=g)
)
update public.tickets t set guest_number=a.guest_number
from repair r join available a on a.event_id=r.event_id and a.position=r.position
where t.id=r.id;

create unique index tickets_event_active_guest_number_key
  on public.tickets(event_id,guest_number) where status in ('valid','used');

-- A sparse high seat remains occupied even when lower numbers are released.
-- Capacity edits must preserve issued/admitted seat identities.
create function private.guard_event_occupied_seat_capacity() returns trigger
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(7281941);
  if exists(select 1 from public.tickets t where t.event_id=new.id
      and t.status in ('valid','used') and t.guest_number>new.capacity) then
    raise exception 'CONFLICT: capacity below occupied ticket seat';
  end if;
  return new;
end;
$$;

create trigger events_occupied_seat_capacity
before update of capacity on public.events
for each row when (old.capacity is distinct from new.capacity)
execute function private.guard_event_occupied_seat_capacity();

-- The private lifetime counter is retained as historical data but no longer
-- participates in allocation. Voiding/deleting a ticket releases its seat.
create or replace function private.issue_tickets(p_booking uuid) returns void
language plpgsql set search_path='' as $$
declare
  booking public.bookings;
  missing integer;
  event_capacity integer;
  available_numbers integer[];
begin
  perform pg_advisory_xact_lock(7281941);
  select * into booking from public.bookings where id=p_booking for update;
  if not found or booking.kind<>'event' or booking.status<>'confirmed'
      or booking.reconciliation_required or private.paid(p_booking)<booking.total_centavos then
    return;
  end if;

  select booking.guests-count(*) into missing from public.tickets
    where booking_id=p_booking and status in ('valid','used');
  if missing<=0 then return; end if;

  select capacity into event_capacity from public.events where id=booking.event_id;
  select array(
    select g from generate_series(1,event_capacity) as g
    where not exists(select 1 from public.tickets t
      where t.event_id=booking.event_id and t.guest_number=g and t.status in ('valid','used'))
    order by g limit missing
  ) into available_numbers;
  if cardinality(available_numbers)<missing then
    raise exception 'CONFLICT: event ticket capacity exceeded';
  end if;

  insert into public.tickets(booking_id,event_id,guest_number)
  select p_booking,booking.event_id,g from unnest(available_numbers) as g;
end;
$$;
