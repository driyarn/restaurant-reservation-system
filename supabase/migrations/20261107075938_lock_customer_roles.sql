-- Enforce the customer role lock against the current, locked profile.
do $migration$
declare
  definition text := pg_get_functiondef('private.command(text,jsonb)'::regprocedure);
  marker text := $marker$ elsif p_action='update_user' then
  if r<>'admin' or reason is null then raise exception 'FORBIDDEN: admin and audit reason required'; end if;
  select * into pr from public.profiles where id=(p_payload->>'id')::uuid for update;
  if not found then raise exception 'NOT_FOUND: user'; end if;$marker$;
  guard text := $guard$
  if pr.role='customer' and coalesce(p_payload->>'role',pr.role)<>'customer' then
   raise exception 'FORBIDDEN: customer roles cannot be changed';
  end if;$guard$;
begin
  -- The original function body may contain Windows line endings.
  definition := replace(definition,E'\r\n',E'\n');
  marker := replace(marker,E'\r\n',E'\n');
  guard := replace(guard,E'\r\n',E'\n');
  if strpos(definition,marker)=0 or strpos(definition,guard)>0
      or strpos(substr(definition,strpos(definition,marker)+length(marker)),marker)>0 then
    raise exception 'Expected a single unmodified user update branch';
  end if;
  execute replace(definition,marker,marker || guard);
end
$migration$;
