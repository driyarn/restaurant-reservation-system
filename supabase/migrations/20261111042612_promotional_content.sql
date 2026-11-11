create table public.promotional_content (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind in ('announcement','boost')),
 title text not null check(length(trim(title)) between 1 and 120), message text not null check(length(trim(message)) between 1 and 2000),
 audience text not null check(audience in ('public','customer')), status text not null check(status in ('draft','published','archived')),
 placement text not null, target_id uuid, starts_at timestamptz, ends_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(ends_at is null or starts_at is null or ends_at>starts_at),
 check((kind='announcement' and placement='announcement' and target_id is null) or (kind='boost' and placement in ('package','event') and target_id is not null))
);
alter table public.promotional_content enable row level security;
revoke all on public.promotional_content from public,anon,authenticated,service_role;
grant select,insert,update on public.promotional_content to service_role;
create function public.change_promotional_content(p_actor uuid,p_id uuid,p_kind text,p_action text,p_content jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare item public.promotional_content; actor_role text;
begin
 select role into actor_role from public.profiles where id=p_actor and active and role='super_admin' for share;
 if not found then raise exception 'FORBIDDEN: An active Super Admin is required.' using errcode='42501'; end if;
 if p_kind not in ('announcement','boost') then raise exception 'INVALID: Unknown promotion type.'; end if;
 if p_id is not null then
  select * into item from public.promotional_content where id=p_id and kind=p_kind for update;
  if not found then raise exception 'NOT_FOUND: Promotion not found.'; end if;
 end if;
 if p_action='archive' and p_id is not null then
  update public.promotional_content set status='archived',updated_at=now() where id=p_id returning * into item;
 elsif p_action='save' then
  if p_kind='boost' and p_content->>'status'<>'archived' then
   if p_content->>'placement'='package' then
    perform id from public.packages where id=(p_content->>'target_id')::uuid and published and not archived for share;
   elsif p_content->>'placement'='event' then
    perform e.id from public.events e join public.packages p on p.id=e.package_id where e.id=(p_content->>'target_id')::uuid and e.published and not e.archived and p.published and not p.archived for share of e,p;
   else raise exception 'INVALID: Choose a package or event placement.';
   end if;
   if not found then raise exception 'INVALID: Choose a published, unarchived target.'; end if;
  end if;
  insert into public.promotional_content(id,kind,title,message,audience,status,placement,target_id,starts_at,ends_at)
  values(coalesce(p_id,gen_random_uuid()),p_kind,p_content->>'title',p_content->>'message',p_content->>'audience',p_content->>'status',p_content->>'placement',(p_content->>'target_id')::uuid,(p_content->>'starts_at')::timestamptz,(p_content->>'ends_at')::timestamptz)
  on conflict(id) do update set title=excluded.title,message=excluded.message,audience=excluded.audience,status=excluded.status,placement=excluded.placement,target_id=excluded.target_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=now() returning * into item;
 else raise exception 'INVALID: Unknown promotion action.';
 end if;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(p_actor,case when p_action='archive' then 'archive' when p_id is null then 'create' else 'update' end,'promotional_content',item.id,jsonb_build_object('kind',p_kind,'status',item.status));
 return to_jsonb(item);
end $$;
revoke all on function public.change_promotional_content(uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.change_promotional_content(uuid,uuid,text,text,jsonb) to service_role;
create function public.read_promotional_content(p_customer boolean,p_now timestamptz default now())
returns table(id uuid,kind text,title text,message text,audience text,placement text,target_id uuid)
language sql stable security invoker set search_path='' as $$
 select c.id,c.kind,c.title,c.message,c.audience,c.placement,c.target_id from public.promotional_content c
 where c.status='published' and (c.audience='public' or p_customer) and (c.starts_at is null or c.starts_at<=p_now) and (c.ends_at is null or c.ends_at>p_now)
 and (c.kind='announcement' or (c.placement='package' and exists(select from public.packages p where p.id=c.target_id and p.published and not p.archived))
 or (c.placement='event' and exists(select from public.events e join public.packages p on p.id=e.package_id where e.id=c.target_id and e.published and not e.archived and p.published and not p.archived)))
 order by c.created_at desc,c.id;
$$;
revoke all on function public.read_promotional_content(boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.read_promotional_content(boolean,timestamptz) to service_role;
