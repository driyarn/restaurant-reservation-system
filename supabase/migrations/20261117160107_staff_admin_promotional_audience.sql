-- Preserve the legacy customer/guest audience and add an internal staff/admin audience.
alter table public.promotional_content drop constraint promotional_content_audience_check;
alter table public.promotional_content add constraint promotional_content_audience_check check(audience in ('public','customer','staff_admin'));

-- Replace the old signature so default arguments remain unambiguous.
drop function public.read_promotional_content(boolean,timestamptz);
create function public.read_promotional_content(p_customer boolean,p_now timestamptz default now(),p_staff_admin boolean default false)
returns table(id uuid,kind text,title text,message text,audience text,placement text,target_id uuid)
language sql stable security invoker set search_path='' as $$
 select c.id,c.kind,c.title,c.message,c.audience,c.placement,c.target_id from public.promotional_content c
 where c.status='published' and (c.audience='public' or (c.audience='customer' and p_customer) or (c.audience='staff_admin' and p_staff_admin)) and (c.starts_at is null or c.starts_at<=p_now) and (c.ends_at is null or c.ends_at>p_now)
 and (c.kind='announcement' or (c.placement='package' and exists(select from public.packages p where p.id=c.target_id and p.published and not p.archived))
 or (c.placement='event' and exists(select from public.events e join public.packages p on p.id=e.package_id where e.id=c.target_id and e.published and not e.archived and p.published and not p.archived)))
 order by c.created_at desc,c.id;
$$;
revoke all on function public.read_promotional_content(boolean,timestamptz,boolean) from public,anon,authenticated;
grant execute on function public.read_promotional_content(boolean,timestamptz,boolean) to service_role;
