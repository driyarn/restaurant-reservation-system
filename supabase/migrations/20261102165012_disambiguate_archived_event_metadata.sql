-- Qualify metadata fallbacks against the locked event record, since the command
-- function also declares a PL/pgSQL variable named title.
do $migration$
declare
 definition text := pg_get_functiondef('private.command(text,jsonb)'::regprocedure);
 old_fragment text := 'title=coalesce(p_payload->>''title'',title),venue=coalesce(p_payload->>''venue'',venue)';
 new_fragment text := 'title=coalesce(p_payload->>''title'',ev.title),venue=coalesce(p_payload->>''venue'',ev.venue)';
begin
 if strpos(definition,old_fragment)=0 then
  raise exception 'Expected archived event metadata update not found in private.command';
 end if;
 execute replace(definition,old_fragment,new_fragment);
end
$migration$;
