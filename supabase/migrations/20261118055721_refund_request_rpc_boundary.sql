-- Match app_command: exposed RPC invokes guarded privileged logic privately.
alter function public.refund_request_command(text,jsonb) set schema private;
revoke all on function private.refund_request_command(text,jsonb) from public,anon;
grant execute on function private.refund_request_command(text,jsonb) to authenticated;
create function public.refund_request_command(p_action text,p_payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select private.refund_request_command(p_action,p_payload);
$$;
revoke all on function public.refund_request_command(text,jsonb) from public,anon;
grant execute on function public.refund_request_command(text,jsonb) to authenticated;
