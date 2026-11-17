-- Email-only invitations retain their intended role without granting operational access.
-- Only the server-owned Auth app marker and matching reservation establish ownership.
create or replace function private.new_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  invite private.user_provisioning;
begin
  if new.raw_app_meta_data->>'operations_invitation_id' is not null then
    select * into invite from private.user_provisioning
    where email = lower(new.email)
      and invitation_id::text = new.raw_app_meta_data->>'operations_invitation_id'
      and completed_at is null and (user_id is null or user_id = new.id)
    for share;
    if not found then
      raise exception 'CONFLICT: The invitation could not be matched to this account.';
    end if;
    insert into public.profiles (id, display_name, role, active)
    values (new.id, invite.display_name, invite.role, false);
  else
    insert into public.profiles (id, display_name)
    values (new.id, left(coalesce(new.raw_user_meta_data->>'display_name', ''), 120));
  end if;
  return new;
end;
$$;

create or replace function private.reserve_user_provisioning(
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
  if invite.role <> p_role or (invite.completed_at is not null and invite.display_name <> btrim(p_display_name)) then
    raise exception 'CONFLICT: An invitation already uses this email with different details.';
  end if;

  begin
    select * into strict identity from auth.users where lower(email) = email_key for share;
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
  -- Change pending details only after proving any existing identity is invitation-owned.
  if invite.completed_at is null then
    if identity.id is not null then
      update public.profiles
      set role = invite.role, active = false, display_name = btrim(p_display_name)
      where id = identity.id and (role = 'customer' or role = invite.role);
      if not found then
        raise exception 'CONFLICT: The invited account is no longer eligible for provisioning.';
      end if;
    end if;
    update private.user_provisioning set display_name = btrim(p_display_name) where email = email_key;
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

create or replace function private.complete_user_provisioning(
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

  update public.profiles set role = invite.role, display_name = invite.display_name, active = true
  where id = invite.user_id and ((role = invite.role and not active) or role = 'customer')
  returning * into profile;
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

-- Repair only incomplete invitations with provable ownership. Completed operations
-- accounts and unrelated Customers retain their existing role and access status.
update public.profiles p
set role = invite.role, active = false, display_name = invite.display_name
from private.user_provisioning invite
join auth.users identity on lower(identity.email) = invite.email
  and identity.raw_app_meta_data->>'operations_invitation_id' = invite.invitation_id::text
where p.id = identity.id and p.role = 'customer' and invite.completed_at is null
  and (invite.user_id is null or invite.user_id = identity.id);

-- CREATE OR REPLACE preserves the existing server-only function grants and wrappers.
