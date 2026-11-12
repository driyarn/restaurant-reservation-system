begin;

insert into auth.users (id, email)
values ('81000000-0000-4000-8000-000000000001', 'website-content-test@example.test');
update public.profiles set display_name = 'Content editor', role = 'super_admin', active = true
where id = '81000000-0000-4000-8000-000000000001';

do $$
begin
  if not exists (select from storage.buckets where id = 'website-content' and not public
    and file_size_limit = 5242880 and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']) then
    raise exception 'Website content storage is not private and constrained';
  end if;
  if has_table_privilege('anon', 'public.website_content', 'SELECT')
    or has_table_privilege('authenticated', 'public.website_content', 'SELECT')
    or has_function_privilege('authenticated', 'public.change_website_content(uuid,integer,text,jsonb,jsonb)', 'EXECUTE') then
    raise exception 'A client can read the content table or invoke its write RPC';
  end if;
end;
$$;

set local role service_role;
do $$
declare
  actor uuid := '81000000-0000-4000-8000-000000000001';
  version integer := (select draft_revision from public.website_content where id);
  previous jsonb := (select published_text from public.website_content where id);
  next_text jsonb := '{"restaurantName":"Draft business name"}';
  next_images jsonb := '{"homeHero":"81000000-0000-4000-8000-000000000002"}';
  saved jsonb;
  published jsonb;
begin
  saved := public.change_website_content(actor, version, 'save', next_text, next_images);
  if saved->'published_text' <> previous or saved->'draft_text'->>'restaurantName' <> 'Draft business name' then
    raise exception 'Saving a draft changed published content';
  end if;
  begin
    perform public.change_website_content(actor, version, 'publish', '{}', '{}');
    raise exception 'A stale publish was accepted';
  exception when raise_exception then
    if sqlerrm not like 'CONFLICT:%' then raise; end if;
  end;
  published := public.change_website_content(actor, version + 1, 'publish', '{}', '{}');
  if published->'published_text' <> saved->'draft_text' or published->'published_images' <> saved->'draft_images'
    or published->>'publisher_name' <> 'Content editor' then
    raise exception 'Published data differs from the saved revision';
  end if;
  perform public.change_website_content(actor, version + 1, 'publish', '{}', '{}');
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.audit_log where actor_id = '81000000-0000-4000-8000-000000000001'
      and actor_role = 'super_admin' and action = 'publish' and entity_type = 'website_content') <> 1 then
    raise exception 'Publish should audit the actor once, including on retry';
  end if;
end;
$$;

update public.profiles set active = false where id = '81000000-0000-4000-8000-000000000001';
set local role service_role;
do $$
begin
  perform public.change_website_content('81000000-0000-4000-8000-000000000001',
    (select draft_revision from public.website_content where id), 'publish', '{}', '{}');
  raise exception 'Disabled Super Admin could publish';
exception when insufficient_privilege then null;
end;
$$;

rollback;
