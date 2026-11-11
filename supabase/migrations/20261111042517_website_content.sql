insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('website-content', 'website-content', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create table public.website_content (
  id boolean primary key default true check (id),
  draft_revision integer not null default 0,
  draft_text jsonb not null default '{}',
  draft_images jsonb not null default '{}',
  published_revision integer not null default 0,
  published_text jsonb not null default '{}',
  published_images jsonb not null default '{}',
  published_at timestamptz,
  publisher_name text
);
insert into public.website_content default values;
alter table public.website_content enable row level security;
revoke all on public.website_content from public, anon, authenticated, service_role;
grant select, update on public.website_content to service_role;
grant insert on public.audit_log to service_role;

create function public.change_website_content(
  p_actor uuid, p_revision integer, p_action text, p_text jsonb, p_images jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  content public.website_content;
  publisher text;
begin
  select display_name into publisher from public.profiles
  where id = p_actor and active and role = 'super_admin' for share;
  if not found then
    raise exception 'FORBIDDEN: An active Super Admin is required.' using errcode = '42501';
  end if;

  select * into strict content from public.website_content where id for update;
  if content.draft_revision is distinct from p_revision then
    raise exception 'CONFLICT: The draft changed. Reload and preview it again.';
  end if;

  if p_action = 'save' then
    update public.website_content set
      draft_text = draft_text || p_text,
      draft_images = draft_images || p_images,
      draft_revision = draft_revision + 1
    where id returning * into content;
  elsif p_action = 'publish' then
    if content.published_revision <> content.draft_revision then
      update public.website_content set
        published_text = draft_text,
        published_images = draft_images,
        published_revision = draft_revision,
        published_at = now(),
        publisher_name = publisher
      where id returning * into content;
      insert into public.audit_log (actor_id, action, entity_type, details)
      values (p_actor, 'publish', 'website_content', jsonb_build_object('revision', p_revision));
    end if;
  else
    raise exception 'INVALID: Unknown website content action.';
  end if;
  return to_jsonb(content);
end;
$$;
revoke all on function public.change_website_content(uuid, integer, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.change_website_content(uuid, integer, text, jsonb, jsonb) to service_role;
