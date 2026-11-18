-- Retire initiation without deleting unresolved operations or refund ledgers.
-- Existing reservations remain protected until provider reconciliation resolves them.
select pg_advisory_xact_lock(7281941);
create or replace function private.prepare_xendit_refund(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 raise exception 'FORBIDDEN: Automated Xendit refund initiation is disabled. Use Record confirmed refund after verifying the provider result.';
end $$;
