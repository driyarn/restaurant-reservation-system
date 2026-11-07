-- Use the same lock as booking and payment commands during the cutover.
select pg_advisory_xact_lock(7281941);

alter table public.tickets drop constraint tickets_booking_id_guest_number_key;
with numbered as (
  select t.id, row_number() over (
    partition by t.event_id order by b.created_at, b.id, t.guest_number
  ) as guest_number
  from public.tickets t
  join public.bookings b on b.id=t.booking_id
)
update public.tickets t
set guest_number=n.guest_number
from numbered n
where t.id=n.id and t.guest_number<>n.guest_number;

alter table public.tickets add constraint tickets_event_guest_number_key unique (event_id,guest_number);
create index tickets_booking_id_idx on public.tickets(booking_id);

-- Keep the last issued number even when a booking edit replaces tickets.
create table private.event_ticket_counters (
  event_id uuid primary key references public.events(id) on delete cascade,
  last_guest_number integer not null check (last_guest_number > 0)
);
revoke all on private.event_ticket_counters from public,anon,authenticated;
insert into private.event_ticket_counters(event_id,last_guest_number)
select event_id,max(guest_number) from public.tickets group by event_id;

create or replace function private.issue_tickets(p_booking uuid) returns void
language plpgsql set search_path='' as $$
declare
  booking public.bookings;
  missing integer;
  last_number integer;
begin
  select * into booking from public.bookings where id=p_booking for update;
  if not found or booking.kind<>'event' or booking.status<>'confirmed'
      or booking.reconciliation_required or private.paid(p_booking)<booking.total_centavos then
    return;
  end if;

  select booking.guests-count(*) into missing from public.tickets where booking_id=p_booking;
  if missing<=0 then return; end if;

  insert into private.event_ticket_counters as counters(event_id,last_guest_number)
  values(booking.event_id,missing)
  on conflict (event_id) do update
  set last_guest_number=counters.last_guest_number+excluded.last_guest_number
  returning last_guest_number into last_number;

  insert into public.tickets(booking_id,event_id,guest_number)
  select p_booking,booking.event_id,g
  from generate_series(last_number-missing+1,last_number) as g;
end;
$$;
