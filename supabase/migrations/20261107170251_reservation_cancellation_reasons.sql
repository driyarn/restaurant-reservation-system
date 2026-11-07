-- Serialize the backfill with reservation commands so no cancellations are missed.
select pg_advisory_xact_lock(7281941);

alter table public.bookings add column cancelled_reason text;

-- Restore recorded reasons without changing assistance requests or expired holds.
with latest_cancellations as (
  select distinct on (entity_id) entity_id, details->>'reason' as reason
  from public.audit_log
  where action='cancel_booking' and entity_type='bookings'
  order by entity_id, created_at desc, id desc
)
update public.bookings b
set cancelled_reason=c.reason
from latest_cancellations c
where b.id=c.entity_id and b.status='cancelled' and not b.hold_expired;

do $migration$
declare
  definition text := pg_get_functiondef('private.command(text,jsonb)'::regprocedure);
  marker text := $marker$set status='cancelled',cancelled_at=now(),hold_expires_at=null,refund_percent=pct,$marker$;
  replacement text := $replacement$set status='cancelled',cancelled_at=now(),cancelled_reason=reason,hold_expires_at=null,refund_percent=pct,$replacement$;
begin
  if strpos(definition,marker)=0
      or strpos(substr(definition,strpos(definition,marker)+length(marker)),marker)>0 then
    raise exception 'Expected one cancellation update';
  end if;
  execute replace(definition,marker,replacement);
end
$migration$;
