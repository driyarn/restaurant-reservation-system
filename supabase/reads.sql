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
