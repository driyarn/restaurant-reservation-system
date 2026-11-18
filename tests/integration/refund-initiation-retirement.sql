begin;
set local role authenticated;
do $$
begin
 begin
  perform public.prepare_xendit_refund('{}'::jsonb);
  raise exception 'TEST: retired initiation unexpectedly allowed';
 exception when others then
  if sqlerrm not like 'FORBIDDEN: Automated Xendit refund initiation is disabled.%' then raise; end if;
 end;
end $$;
rollback;
