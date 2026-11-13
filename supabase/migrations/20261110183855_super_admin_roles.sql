alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer','staff','admin','super_admin'));

alter policy profile_read on public.profiles using (
  (select private.current_role()) in ('admin','super_admin')
  or ((select private.current_role())='staff' and (role='customer' or id=(select auth.uid())))
  or ((select private.current_role())='customer' and id=(select auth.uid()))
);
alter policy bookings_read on public.bookings using (
  (select private.current_role()) in ('staff','admin','super_admin')
  or ((select private.current_role())='customer' and customer_id=(select auth.uid()))
);

-- Preserve historical offering metadata embedded in operational records.
alter policy packages_read on public.packages using (
  (published and not archived) or (select private.current_role()) in ('staff','admin','super_admin')
);
alter policy events_read on public.events using (
  (published and not archived) or (select private.current_role()) in ('staff','admin','super_admin')
);
alter policy resources_read on public.resources using (
  (active and not archived) or (select private.current_role()) in ('staff','admin','super_admin')
);

do $migration$
declare
  table_name text;
begin
  foreach table_name in array array['packages','resources'] loop
    execute format('drop policy admin_insert on public.%I',table_name);
    execute format('drop policy admin_update on public.%I',table_name);
    execute format('create policy super_admin_insert on public.%I for insert to authenticated with check ((select private.current_role())=''super_admin'')',table_name);
    execute format('create policy super_admin_update on public.%I for update to authenticated using ((select private.current_role())=''super_admin'') with check ((select private.current_role())=''super_admin'')',table_name);
  end loop;
end
$migration$;

alter policy admin_read on public.expenses
  using ((select private.current_role()) in ('admin','super_admin'));
alter policy admin_insert on public.expenses
  with check ((select private.current_role()) in ('admin','super_admin'));
alter policy admin_update on public.expenses
  using ((select private.current_role()) in ('admin','super_admin'))
  with check ((select private.current_role()) in ('admin','super_admin'));

-- Keep the existing command implementations and grants. Require each expected
-- guard to match so schema drift cannot silently leave a privileged path open.
do $migration$
declare
  target regprocedure;
  definition text;
  change record;
begin
  foreach target in array array[
    'private.command(text,jsonb)'::regprocedure,
    'private.read_data(text,jsonb)'::regprocedure,
    'private.provider_refund(jsonb)'::regprocedure
  ] loop
    definition := replace(pg_get_functiondef(target),E'\r\n',E'\n');
    for change in
      select marker,replacement,expected
      from (values
        ('command', $old$if r<>'admin' or reason is null then raise exception 'FORBIDDEN: admin and audit reason required'; end if;$old$,
          $new$if r<>'super_admin' or reason is null then raise exception 'FORBIDDEN: Super Admin and audit reason required'; end if;$new$, 1),
        ('command', $old$if pr.role='customer' and coalesce(p_payload->>'role',pr.role)<>'customer' then
   raise exception 'FORBIDDEN: customer roles cannot be changed';
  end if;$old$,
          $new$if pr.role not in ('staff','admin')
   or (p_payload ? 'role' and coalesce(p_payload->>'role','') not in ('staff','admin')) then
   raise exception 'FORBIDDEN: only Staff and Admin accounts can be managed';
  end if;$new$, 1),
        ('command', $old$if r<>'admin' then raise exception 'FORBIDDEN: admin required'; end if;$old$,
          $new$if r<>'super_admin' then raise exception 'FORBIDDEN: Super Admin required'; end if;$new$, 3),
        ('command', $old$r not in ('staff','admin')$old$, $new$r not in ('staff','admin','super_admin')$new$, 4),
        ('command', $old$if r<>'admin' then raise exception 'REVIEW_REQUIRED:$old$,
          $new$if r not in ('admin','super_admin') then raise exception 'REVIEW_REQUIRED:$new$, 1),
        ('command', $old$if r='admin' and b.refund_percent is null$old$,
          $new$if r in ('admin','super_admin') and b.refund_percent is null$new$, 1),
        ('read_data', $old$r in ('staff','admin')$old$, $new$r in ('staff','admin','super_admin')$new$, 4),
        ('read_data', $old$p_action<>'accounting' or r<>'admin'$old$,
          $new$p_action<>'accounting' or r not in ('admin','super_admin')$new$, 1),
        ('provider_refund', $old$where id=a and role='admin' and active$old$,
          $new$where id=a and role in ('admin','super_admin') and active$new$, 1)
      ) as changes(function_name,marker,replacement,expected)
      where function_name=(select proname from pg_proc where oid=target::oid)
    loop
      if (length(definition)-length(replace(definition,change.marker,'')))/length(change.marker) <> change.expected then
        raise exception 'Unexpected role guard in %: %',target,change.marker;
      end if;
      definition := replace(definition,change.marker,change.replacement);
    end loop;
    execute definition;
  end loop;
end
$migration$;

create or replace function private.admin_user_emails(p_ids uuid[])
returns table (id uuid, email text)
language plpgsql stable security definer set search_path=''
as $$
begin
  if coalesce(private.current_role(),'') not in ('admin','super_admin') then
    raise exception 'FORBIDDEN: admin required' using errcode='42501';
  end if;

  return query
    select u.id,u.email::text from auth.users u where u.id=any(p_ids);
end;
$$;
