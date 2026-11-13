create table private.user_provisioning (
  email text primary key check (email = lower(btrim(email))),
  invitation_id uuid not null unique default gen_random_uuid(),
  role text not null check (role in ('staff', 'admin')),
  display_name text not null check (length(display_name) between 1 and 100),
  user_id uuid unique references public.profiles(id),
  setup_claim_id uuid,
  setup_claim_until timestamptz,
  setup_sent_at timestamptz,
  completed_at timestamptz
);
alter table private.user_provisioning enable row level security;
revoke all on private.user_provisioning from public, anon, authenticated, service_role;

create function private.reserve_user_provisioning(
  p_actor_id uuid, p_email text, p_display_name text, p_role text
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  invite private.user_provisioning;
  identity auth.users;
  email_key text := lower(btrim(p_email));
begin
  perform 1 from public.profiles
  where id = p_actor_id and role = 'super_admin' and active for share;
  if not found then
    raise exception 'FORBIDDEN: An active Super Admin is required.';
  end if;
  if p_role is null or p_role not in ('staff', 'admin')
     or p_display_name is null or length(btrim(p_display_name)) not between 1 and 100
     or email_key is null or length(email_key) > 254 or email_key !~ '^[^@[:space:]]+@[^@[:space:]]+$' then
    raise exception 'INVALID: Enter an email, display name, and Staff or Admin role.';
  end if;

  insert into private.user_provisioning (email, role, display_name)
  values (email_key, p_role, btrim(p_display_name))
  on conflict (email) do nothing;
  select * into strict invite from private.user_provisioning where email = email_key for update;
  if invite.role <> p_role or invite.display_name <> btrim(p_display_name) then
    raise exception 'CONFLICT: An invitation already uses this email with different details.';
  end if;

  begin
    select * into strict identity from auth.users where lower(email) = email_key;
  exception
    when no_data_found then null;
    when too_many_rows then raise exception 'CONFLICT: An account already uses this email.';
  end;
  if identity.id is not null and (
    identity.raw_app_meta_data->>'operations_invitation_id' is distinct from invite.invitation_id::text
    or (invite.user_id is not null and invite.user_id <> identity.id)
  ) then
    raise exception 'CONFLICT: An account already uses this email.';
  end if;
  if invite.user_id is not null and identity.id is null then
    raise exception 'CONFLICT: The invited account no longer uses this email.';
  end if;
  if invite.user_id is null and identity.id is not null then
    update private.user_provisioning set user_id = identity.id where email = email_key;
  end if;
  return jsonb_build_object(
    'invitation_id', invite.invitation_id,
    'user_id', identity.id,
    'completed', case when invite.completed_at is not null
      then (select to_jsonb(p) from public.profiles p where p.id = invite.user_id) end
  );
end;
$$;

create function private.claim_user_provisioning_setup(
  p_actor_id uuid, p_email text, p_invitation_id uuid, p_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  invite private.user_provisioning;
  claim_id uuid := gen_random_uuid();
begin
  perform 1 from public.profiles
  where id = p_actor_id and role = 'super_admin' and active for share;
  if not found then
    raise exception 'FORBIDDEN: An active Super Admin is required.';
  end if;
  select * into invite from private.user_provisioning
  where email = lower(btrim(p_email)) and invitation_id = p_invitation_id
    and user_id = p_user_id for update;
  if not found then
    raise exception 'CONFLICT: The invitation could not be matched to this account.';
  end if;
  perform 1 from auth.users
  where id = invite.user_id and lower(email) = invite.email and email_confirmed_at is not null
    and not coalesce(is_anonymous, false)
    and raw_app_meta_data->>'operations_invitation_id' = invite.invitation_id::text
  for share;
  if not found then
    raise exception 'CONFLICT: The invitation could not be matched to this account.';
  end if;
  if invite.setup_sent_at is not null then
    return jsonb_build_object('sent', true);
  end if;
  if invite.setup_claim_until > clock_timestamp() then
    raise exception 'CONFLICT: A setup email is already being sent. Please try again shortly.';
  end if;
  update private.user_provisioning
  set setup_claim_id = claim_id, setup_claim_until = clock_timestamp() + interval '2 minutes'
  where email = invite.email;
  return jsonb_build_object('sent', false, 'claim_id', claim_id);
end;
$$;

create function private.record_user_provisioning_setup(
  p_actor_id uuid, p_email text, p_invitation_id uuid, p_user_id uuid, p_claim_id uuid, p_sent boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles
  where id = p_actor_id and role = 'super_admin' and active for share;
  if not found then
    raise exception 'FORBIDDEN: An active Super Admin is required.';
  end if;
  update private.user_provisioning
  set setup_claim_id = null, setup_claim_until = null,
      setup_sent_at = case when p_sent then clock_timestamp() end
  where email = lower(btrim(p_email)) and invitation_id = p_invitation_id and user_id = p_user_id
    and setup_claim_id = p_claim_id and setup_sent_at is null;
  if not found then
    raise exception 'CONFLICT: The setup email claim is no longer current. Please try again.';
  end if;
end;
$$;

create function private.complete_user_provisioning(
  p_actor_id uuid, p_email text, p_display_name text, p_role text, p_invitation_id uuid
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  invite private.user_provisioning;
  profile public.profiles;
begin
  perform 1 from public.profiles
  where id = p_actor_id and role = 'super_admin' and active for share;
  if not found then
    raise exception 'FORBIDDEN: An active Super Admin is required.';
  end if;
  select * into invite from private.user_provisioning
  where email = lower(btrim(p_email)) and invitation_id = p_invitation_id for update;
  if not found or invite.user_id is null or invite.role is distinct from p_role
     or invite.display_name is distinct from btrim(p_display_name) then
    raise exception 'CONFLICT: The invitation could not be matched to this account.';
  end if;
  perform 1 from auth.users
  where id = invite.user_id and lower(email) = invite.email and email_confirmed_at is not null
    and not coalesce(is_anonymous, false)
    and raw_app_meta_data->>'operations_invitation_id' = invite.invitation_id::text
  for share;
  if not found then
    raise exception 'CONFLICT: The invitation could not be matched to this account.';
  end if;
  if invite.completed_at is not null then
    return (select to_jsonb(p) from public.profiles p where p.id = invite.user_id);
  end if;
  if invite.setup_sent_at is null then
    raise exception 'CONFLICT: The setup email must be sent before provisioning.';
  end if;

  update public.profiles set role = invite.role, display_name = invite.display_name
  where id = invite.user_id and role = 'customer' and active returning * into profile;
  if not found then
    raise exception 'CONFLICT: The invited account is no longer eligible for provisioning.';
  end if;
  update private.user_provisioning set completed_at = now() where email = invite.email;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (p_actor_id, 'provision_user', 'profile', invite.user_id,
    jsonb_build_object('role', invite.role, 'invitation_id', invite.invitation_id));
  return to_jsonb(profile);
end;
$$;

create function private.bootstrap_super_admin(p_email text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  target_id uuid;
  profile public.profiles;
begin
  perform pg_advisory_xact_lock(612015, 1);
  begin
    select id into strict target_id from auth.users
    where lower(email) = lower(btrim(p_email)) and email_confirmed_at is not null
      and not coalesce(is_anonymous, false)
      and raw_app_meta_data->>'operations_invitation_id' is null
    for share;
  exception
    when no_data_found then raise exception 'INVALID: A registered, email-confirmed account is required.';
    when too_many_rows then raise exception 'CONFLICT: More than one verified account uses this email.';
  end;
  select * into profile from public.profiles where id = target_id for update;
  if not found or not profile.active then
    raise exception 'INVALID: An active account is required.';
  end if;
  if profile.role = 'super_admin' then
    return jsonb_build_object('id', profile.id, 'role', profile.role);
  end if;
  if exists (select 1 from public.profiles where role = 'super_admin') then
    raise exception 'CONFLICT: A Super Admin already exists.';
  end if;
  if profile.role <> 'customer' then
    raise exception 'INVALID: Supply a verified Customer account for the first Super Admin.';
  end if;
  update public.profiles set role = 'super_admin' where id = profile.id;
  insert into public.audit_log (actor_id, action, entity_type, entity_id, details)
  values (profile.id, 'bootstrap_super_admin', 'profile', profile.id, jsonb_build_object('previous_role', profile.role));
  return jsonb_build_object('id', profile.id, 'role', 'super_admin');
end;
$$;

create function public.reserve_user_provisioning(
  p_actor_id uuid, p_email text, p_display_name text, p_role text
) returns jsonb language sql security invoker set search_path = ''
as $$ select private.reserve_user_provisioning(p_actor_id, p_email, p_display_name, p_role) $$;

create function public.complete_user_provisioning(
  p_actor_id uuid, p_email text, p_display_name text, p_role text, p_invitation_id uuid
) returns jsonb language sql security invoker set search_path = ''
as $$ select private.complete_user_provisioning(p_actor_id, p_email, p_display_name, p_role, p_invitation_id) $$;

create function public.claim_user_provisioning_setup(
  p_actor_id uuid, p_email text, p_invitation_id uuid, p_user_id uuid
) returns jsonb language sql security invoker set search_path = ''
as $$ select private.claim_user_provisioning_setup(p_actor_id, p_email, p_invitation_id, p_user_id) $$;

create function public.record_user_provisioning_setup(
  p_actor_id uuid, p_email text, p_invitation_id uuid, p_user_id uuid, p_claim_id uuid, p_sent boolean
) returns void language sql security invoker set search_path = ''
as $$ select private.record_user_provisioning_setup(p_actor_id, p_email, p_invitation_id, p_user_id, p_claim_id, p_sent) $$;

create function public.bootstrap_super_admin(p_email text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.bootstrap_super_admin(p_email) $$;

revoke all on function
  public.reserve_user_provisioning(uuid, text, text, text),
  public.complete_user_provisioning(uuid, text, text, text, uuid),
  public.claim_user_provisioning_setup(uuid, text, uuid, uuid),
  public.record_user_provisioning_setup(uuid, text, uuid, uuid, uuid, boolean),
  public.bootstrap_super_admin(text),
  private.reserve_user_provisioning(uuid, text, text, text),
  private.complete_user_provisioning(uuid, text, text, text, uuid),
  private.claim_user_provisioning_setup(uuid, text, uuid, uuid),
  private.record_user_provisioning_setup(uuid, text, uuid, uuid, uuid, boolean),
  private.bootstrap_super_admin(text)
from public, anon, authenticated;

grant execute on function
  public.reserve_user_provisioning(uuid, text, text, text),
  public.complete_user_provisioning(uuid, text, text, text, uuid),
  public.claim_user_provisioning_setup(uuid, text, uuid, uuid),
  public.record_user_provisioning_setup(uuid, text, uuid, uuid, uuid, boolean),
  public.bootstrap_super_admin(text),
  private.reserve_user_provisioning(uuid, text, text, text),
  private.complete_user_provisioning(uuid, text, text, text, uuid),
  private.claim_user_provisioning_setup(uuid, text, uuid, uuid),
  private.record_user_provisioning_setup(uuid, text, uuid, uuid, uuid, boolean),
  private.bootstrap_super_admin(text)
to service_role;
