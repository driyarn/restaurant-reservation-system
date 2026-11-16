-- Include Super Admin actors in General Logs; Admin readers remain Staff-only.
-- Keep the existing role snapshot trigger, raw-table restrictions and reader grants.
drop index public.audit_visible_order;
create index audit_visible_order on public.audit_log (created_at desc, id desc)
  where actor_role in ('staff', 'admin', 'super_admin');

create or replace function private.read_audit(p_payload jsonb) returns jsonb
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
  if role_filter is not null and role_filter not in ('staff', 'admin', 'super_admin') then
    raise exception 'INVALID: Select Staff, Admin or Super Admin activity.';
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
    where l.actor_role in ('staff', 'admin', 'super_admin')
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
      count(*) filter (where actor_role = 'super_admin') as super_admin,
      count(*) filter (where actor_role = 'admin') as admin,
      count(*) filter (where actor_role = 'staff') as staff,
      count(distinct entity_id) filter (where module = 'bookings') as bookings
    from filtered
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc, id desc) from page), '[]'::jsonb),
    'total', total,
    'counts', jsonb_build_object('super_admin', super_admin, 'admin', admin, 'staff', staff, 'bookings', bookings)
  ) into response from totals;
  return response;
end;
$$;
revoke all on function private.read_audit(jsonb) from public, anon, authenticated;
grant execute on function private.read_audit(jsonb) to authenticated;

