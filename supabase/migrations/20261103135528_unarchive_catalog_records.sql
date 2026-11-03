-- Add admin-only unarchive while preserving the existing command and grants.
do $migration$
declare
 definition text := pg_get_functiondef('private.command(text,jsonb)'::regprocedure);
 marker text := $marker$ elsif p_action='archive_record' then$marker$;
 addition text := $branch$ elsif p_action='unarchive_record' then
  if r<>'admin' then raise exception 'FORBIDDEN: admin required'; end if;
  if reason is null or length(reason)<3 or length(reason)>1000 then raise exception 'INVALID: unarchive reason required'; end if;
  bid:=(p_payload->>'id')::uuid;
  -- Unarchive returns records to review, without reopening sales or occupancy.
  if p_payload->>'table'='packages' then update public.packages set archived=false,published=false,updated_at=now() where id=bid and archived returning to_jsonb(packages.*) into result;
  elsif p_payload->>'table'='resources' then update public.resources set archived=false,active=false,updated_at=now() where id=bid and archived returning to_jsonb(resources.*) into result;
  elsif p_payload->>'table'='events' then update public.events set archived=false,published=false,updated_at=now() where id=bid and archived returning to_jsonb(events.*) into result;
  else raise exception 'INVALID: unarchive table'; end if;
  if result is null then raise exception 'NOT_FOUND: archived record'; end if;
  insert into public.audit_log(actor_id,action,entity_type,entity_id,details) values(a,p_action,p_payload->>'table',bid,jsonb_build_object('reason',reason));
  return result;
$branch$;
begin
 if strpos(definition,marker)=0 or strpos(definition,'p_action=''unarchive_record''')>0 then
  raise exception 'Expected command archive branch not found or unarchive already exists';
 end if;
 execute replace(definition,marker,addition || marker);
end
$migration$;
