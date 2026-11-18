-- Confirmed ledger inserts already require service verification for online payments.
-- Release matching legacy holds atomically with the ledger, never on UI input alone.
select pg_advisory_xact_lock(7281941);
create function private.reconcile_retired_refund_record() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.xendit_refund_operations o set status='succeeded',failure_code=null,updated_at=now()
 where o.payment_id=new.payment_id and o.booking_id=new.booking_id
 and o.provider_refund_id=new.provider_refund_id and o.amount_centavos=new.amount_centavos
 and o.status in ('creating','pending','review')
 and exists(select 1 from public.payments p where p.id=new.payment_id and p.method='xendit' and p.status='paid');
 return new;
end $$;
revoke all on function private.reconcile_retired_refund_record() from public,anon,authenticated;
create trigger reconcile_retired_refund_record after insert on public.refunds
for each row execute function private.reconcile_retired_refund_record();
