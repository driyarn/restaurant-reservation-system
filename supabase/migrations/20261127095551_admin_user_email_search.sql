create function private.admin_search_user_ids(p_query text)
returns table (id uuid)
language plpgsql stable security definer set search_path=''
as $$
begin
  if coalesce(private.current_role(),'') not in ('admin','super_admin') then
    raise exception 'FORBIDDEN: admin required' using errcode='42501';
  end if;
  if p_query is null or length(trim(p_query)) not between 1 and 120 then
    raise exception 'INVALID: search query must contain 1 to 120 characters' using errcode='22023';
  end if;
  return query select u.id from auth.users u where position(lower(trim(p_query)) in lower(coalesce(u.email,'')))>0;
end;
$$;

create function public.admin_search_user_ids(p_query text)
returns table (id uuid)
language sql stable security invoker set search_path=''
as $$ select * from private.admin_search_user_ids(p_query) $$;

revoke all on function private.admin_search_user_ids(text), public.admin_search_user_ids(text)
  from public, anon, authenticated, service_role;
grant execute on function private.admin_search_user_ids(text), public.admin_search_user_ids(text)
  to authenticated;
