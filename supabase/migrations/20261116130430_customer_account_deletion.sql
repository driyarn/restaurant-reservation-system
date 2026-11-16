-- Historical identities keep their UUID so financial and reservation FKs survive.
-- Only Auth's hard-delete transaction may anonymize a customer through this path.
select pg_advisory_xact_lock(7281941);
alter table public.profiles drop constraint profiles_id_fkey;
alter table public.profiles add column deleted_at timestamptz;

-- Profile editing also has a direct column-granted UPDATE path. A statement
-- could authorize before waiting for the deletion row lock; inspect OLD again
-- in the row trigger so the resulting tombstone can never be repopulated.
create function private.protect_deleted_customer_profile() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.deleted_at is not null then raise exception 'FORBIDDEN: deleted customer profile cannot be changed'; end if;
 return new;
end $$;
create trigger protect_deleted_customer_profile before update on public.profiles
 for each row execute function private.protect_deleted_customer_profile();

create function private.check_customer_deletion(p_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare profile_row public.profiles;
begin
 perform pg_advisory_xact_lock(7281941);
 select * into profile_row from public.profiles where id=p_user_id for update;
 if not found or profile_row.role<>'customer' or not profile_row.active or profile_row.deleted_at is not null then
  raise exception 'FORBIDDEN: active customer account required';
 end if;
 if exists(select 1 from public.bookings b where b.customer_id=p_user_id and
   (b.status in ('pending','confirmed') or b.reconciliation_required or b.refund_requires_review
    or (b.status='completed' and private.paid(b.id)<b.total_centavos)
    or (b.status='cancelled' and b.refund_percent is not null and
      floor(private.paid(b.id)*b.refund_percent/100.0)>(select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.booking_id=b.id)))) then
  raise exception 'CONFLICT: resolve active reservations, outstanding balances and pending refunds before deleting your account';
 end if;
 if exists(select 1 from public.payments p join public.bookings b on b.id=p.booking_id
   where b.customer_id=p_user_id and (p.status in ('creating','pending') or p.reconciliation_required))
 or exists(select 1 from public.cancellation_requests r join public.bookings b on b.id=r.booking_id
   where b.customer_id=p_user_id and r.status='pending') then
  raise exception 'CONFLICT: resolve pending payments, reconciliation and cancellation requests before deleting your account';
 end if;
end $$;

create function public.check_customer_deletion(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
 perform private.check_customer_deletion(p_user_id);
 return '{"eligible":true}'::jsonb;
end $$;

-- Remove personal free text recursively while retaining audit IDs, amounts,
-- policy decisions, status and timestamps for accounting and investigation.
create function private.scrub_deleted_customer_details(p_value jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare result jsonb; item record;
begin
 if jsonb_typeof(p_value)='object' then
  result:='{}';
  for item in select key,value from jsonb_each(p_value) loop
   if item.key not in ('notes','reason','request_reason','decision_reason','cancellation_reason','cancelled_reason','display_name','phone','email','customer_email','customer_name','name','password') then
    result:=result||jsonb_build_object(item.key,private.scrub_deleted_customer_details(item.value));
   end if;
  end loop;
  return result;
 elsif jsonb_typeof(p_value)='array' then
  select coalesce(jsonb_agg(private.scrub_deleted_customer_details(value)),'[]') into result from jsonb_array_elements(p_value);
  return result;
 end if;
 return p_value;
end $$;

create function private.delete_customer_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform private.check_customer_deletion(old.id);
 update public.profiles set display_name='Deleted customer',phone='',active=false,deleted_at=now() where id=old.id;
 update public.bookings set notes='',cancellation_reason=null,cancelled_reason=null where customer_id=old.id;
 update public.cancellation_requests set request_reason='Account deleted',decision_reason=case when decision_reason is null then null else 'Account deleted' end
  where booking_id in (select id from public.bookings where customer_id=old.id);
 update public.refunds set reason='Account deleted' where booking_id in (select id from public.bookings where customer_id=old.id);
 update public.audit_log set details=private.scrub_deleted_customer_details(details)
  where actor_id=old.id
    or (entity_type='profiles' and entity_id=old.id)
    or (entity_type='bookings' and entity_id in (select id from public.bookings where customer_id=old.id))
    or (entity_type='payments' and entity_id in (select p.id from public.payments p join public.bookings b on b.id=p.booking_id where b.customer_id=old.id))
    or (entity_type='refunds' and entity_id in (select f.id from public.refunds f join public.bookings b on b.id=f.booking_id where b.customer_id=old.id))
    or (entity_type='cancellation_requests' and entity_id in (select r.id from public.cancellation_requests r join public.bookings b on b.id=r.booking_id where b.customer_id=old.id));
 return old;
end $$;
create trigger guard_customer_identity_deletion before delete on auth.users for each row execute function private.delete_customer_identity();

-- A command may have waited behind deletion after reading its role. Repeat
-- authorization under the global lock before any idempotency return or write.
do $migration$
declare target regprocedure; definition text; marker text:='perform pg_advisory_xact_lock(7281941);'; replacement text;
begin
 foreach target in array array['private.command(text,jsonb)'::regprocedure,'private.cancellation_command(text,jsonb)'::regprocedure] loop
  definition:=pg_get_functiondef(target);
  if (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 then raise exception 'Unexpected command deletion guard: %',target; end if;
  replacement:=marker||' if private.current_role() is null then raise exception ''FORBIDDEN: active account required''; end if;';
  execute replace(definition,marker,replacement);
 end loop;
end $migration$;

revoke all on function private.check_customer_deletion(uuid),private.delete_customer_identity(),private.protect_deleted_customer_profile(),private.scrub_deleted_customer_details(jsonb),public.check_customer_deletion(uuid) from public,anon,authenticated;
grant execute on function public.check_customer_deletion(uuid) to service_role;
