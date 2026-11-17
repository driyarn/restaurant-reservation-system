begin;
do $test$
declare definition text; target regprocedure; relation regclass;
begin
 foreach relation in array array['public.payments'::regclass,'public.refunds'::regclass] loop
  select pg_get_constraintdef(oid) into definition from pg_constraint
   where conrelid=relation and conname=case when relation='public.payments'::regclass then 'payments_method_check' else 'refunds_method_check' end;
  if definition is null or definition like '%paymongo%' or definition not like '%xendit%' or definition not like '%cash%' then
   raise exception 'Only cash and Xendit methods must be permitted: %',relation;
  end if;
 end loop;
 foreach target in array array['private.command(text,jsonb)'::regprocedure,'private.provider_refund(jsonb)'::regprocedure,'private.checkout_result(text,jsonb)'::regprocedure] loop
  if pg_get_functiondef(target) ilike '%paymongo%' then raise exception 'Retired provider still active in %',target; end if;
 end loop;
 if pg_get_indexdef('public.one_active_checkout'::regclass) ilike '%paymongo%' then raise exception 'Retired provider remains in checkout index'; end if;
 if has_function_privilege('authenticated','public.finalize_provider_checkout(jsonb)','execute')
  or has_function_privilege('authenticated','public.finalize_provider_refund(jsonb)','execute')
  or has_function_privilege('anon','public.apply_provider_payment(jsonb)','execute') then
  raise exception 'Trusted provider RPC permissions widened';
 end if;
end $test$;
rollback;
