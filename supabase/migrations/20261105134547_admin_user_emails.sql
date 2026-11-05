-- Keep Auth emails out of profiles, which staff and customers can also read.
create function private.admin_user_emails(p_ids uuid[])
returns table (id uuid, email text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.current_role() is distinct from 'admin' then
    raise exception 'FORBIDDEN: admin required' using errcode = '42501';
  end if;

  return query
    select u.id, u.email::text
    from auth.users u
    where u.id = any(p_ids);
end;
$$;

create function public.admin_user_emails(p_ids uuid[])
returns table (id uuid, email text)
language sql stable security invoker set search_path = ''
as $$ select * from private.admin_user_emails(p_ids) $$;

revoke all on function private.admin_user_emails(uuid[]), public.admin_user_emails(uuid[])
  from public, anon, authenticated, service_role;
grant execute on function private.admin_user_emails(uuid[]), public.admin_user_emails(uuid[])
  to authenticated;
