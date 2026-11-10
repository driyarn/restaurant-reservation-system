alter table public.audit_log add column actor_role text
  check (actor_role in ('customer', 'staff', 'admin', 'super_admin'));

drop policy admin_read on public.audit_log;
revoke all on public.audit_log from public, anon, authenticated;

create index audit_visible_order on public.audit_log (created_at desc, id desc)
  where actor_role in ('staff', 'admin');

-- Existing rows retain NULL because the current profile cannot establish an historical role.
create function private.snapshot_audit_actor_role() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select role into new.actor_role from public.profiles where id = new.actor_id;
  return new;
end;
$$;
revoke all on function private.snapshot_audit_actor_role() from public, anon, authenticated;

create trigger snapshot_actor_role before insert on public.audit_log
  for each row execute function private.snapshot_audit_actor_role();

create function private.audit_financial_or_ticket_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  fields jsonb;
  action_name text := lower(tg_op);
  actor_id uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    select jsonb_agg(key order by key) into fields
    from jsonb_each(to_jsonb(new))
    where key in ('status', 'paid_at', 'expires_at', 'reconciliation_required', 'checked_in_at', 'amount_centavos')
      and value is distinct from to_jsonb(old)->key;
    if fields is null then return new; end if;
    if tg_table_name = 'tickets' and to_jsonb(new)->>'status' = 'used' then action_name := 'check_in'; end if;
  elsif tg_table_name = 'payments' and to_jsonb(new)->>'method' = 'cash' then
    action_name := 'record_cash';
  elsif tg_table_name = 'refunds' then
    action_name := 'record_refund';
    -- The trusted provider RPC writes the validated human actor on the refund row.
    actor_id := new.created_by;
  end if;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (actor_id, action_name, tg_table_name, new.id,
    jsonb_build_object('changed_fields', coalesce(fields, '[]'::jsonb)));
  return new;
end;
$$;
revoke all on function private.audit_financial_or_ticket_change() from public, anon, authenticated;

create trigger audit_payment_change after insert or update on public.payments
  for each row execute function private.audit_financial_or_ticket_change();
create trigger audit_refund_change after insert or update on public.refunds
  for each row execute function private.audit_financial_or_ticket_change();
create trigger audit_ticket_change after insert or update on public.tickets
  for each row execute function private.audit_financial_or_ticket_change();

create function private.read_audit(p_payload jsonb) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  viewer_role text := private.current_role();
  role_filter text := nullif(p_payload->>'role', '');
  module_filter text := nullif(p_payload->>'module', '');
  search_text text := lower(left(btrim(coalesce(p_payload->>'q', '')), 120));
  is_export boolean := p_payload->>'export' = 'true';
  page_limit integer := least(greatest(coalesce((p_payload->>'limit')::integer, 50), 1), 200);
  page_offset integer := least(greatest(coalesce((p_payload->>'offset')::integer, 0), 0), 100000);
  response jsonb;
begin
  if auth.uid() is null or coalesce(viewer_role, '') not in ('admin', 'super_admin') then
    raise exception 'FORBIDDEN: Admin access is required.' using errcode = '42501';
  end if;
  if role_filter is not null and role_filter not in ('staff', 'admin') then
    raise exception 'INVALID: Select Staff or Admin activity.';
  end if;
  if is_export then
    page_limit := 10001;
    page_offset := 0;
  end if;

  with scoped as (
    select l.id, l.actor_id, p.display_name as actor_name, l.actor_role,
      case when l.entity_type = 'profile' then 'profiles' else l.entity_type end as module,
      l.action, l.entity_type, l.entity_id, l.created_at, 'success'::text as result
    from public.audit_log l
    left join public.profiles p on p.id = l.actor_id
    where l.actor_role in ('staff', 'admin')
      and (l.actor_role = 'staff' or viewer_role = 'super_admin')
  ), filtered as (
    select * from scoped
    where (role_filter is null or actor_role = role_filter)
      and (module_filter is null or module = module_filter)
      and (search_text = '' or strpos(lower(concat_ws(' ', id, actor_name, actor_id,
        actor_role, module, replace(action, '_', ' '), action, entity_id, result)), search_text) > 0)
  ), page as (
    select * from filtered order by created_at desc, id desc limit page_limit offset page_offset
  ), totals as (
    select count(*) as total,
      count(*) filter (where actor_role = 'admin') as admin,
      count(*) filter (where actor_role = 'staff') as staff,
      count(distinct entity_id) filter (where module = 'bookings') as bookings
    from filtered
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc, id desc) from page), '[]'::jsonb),
    'total', total,
    'counts', jsonb_build_object('admin', admin, 'staff', staff, 'bookings', bookings)
  ) into response from totals;
  return response;
end;
$$;
revoke all on function private.read_audit(jsonb) from public, anon, authenticated;
grant execute on function private.read_audit(jsonb) to authenticated;

create or replace function public.app_read(p_action text, p_payload jsonb default '{}') returns jsonb
language sql security invoker set search_path = ''
as $$
  select case when p_action = 'audit' then private.read_audit(p_payload)
    else private.read_data(p_action, p_payload) end
$$;
