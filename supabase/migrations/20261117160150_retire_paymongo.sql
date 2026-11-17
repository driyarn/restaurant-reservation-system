-- PayMongo was never used here. Abort rather than delete or relabel any
-- unexpected financial history. Lock before checking to exclude concurrent writes.
select pg_advisory_xact_lock(7281941);
lock table public.payments,public.refunds in access exclusive mode;
do $guard$
begin
 if exists(select 1 from public.payments where method='paymongo')
  or exists(select 1 from public.refunds where method='paymongo') then
  raise exception 'PayMongo retirement blocked: unexpected financial history requires review';
 end if;
end $guard$;

alter table public.payments drop constraint payments_method_check;
alter table public.payments add constraint payments_method_check check(method in ('cash','xendit'));
alter table public.refunds drop constraint refunds_method_check;
alter table public.refunds add constraint refunds_method_check check(method in ('cash','xendit'));
drop index public.one_active_checkout;
create unique index one_active_checkout on public.payments(booking_id) where method='xendit' and status in ('creating','pending');

-- Replacing existing definitions preserves their security attributes and grants.
-- Each edit requires the exact predecessor fragment once, so drift fails closed.
create function pg_temp.retire_payment_replace(definition text,marker text,replacement text)
returns text language plpgsql as $guard$
declare matches integer;
begin
 definition:=replace(definition,E'\r\n',E'\n');
 matches:=(length(definition)-length(replace(definition,marker,'')))/length(marker);
 if matches<>1 then raise exception 'Unexpected payment retirement fragment (expected 1, found %): %',matches,marker; end if;
 return replace(definition,marker,replacement);
end $guard$;

do $migration$
declare definition text:=pg_get_functiondef('private.command(text,jsonb)'::regprocedure);
begin
 definition:=pg_temp.retire_payment_replace(definition,$o$pay.method in ('paymongo','xendit')$o$,$n$pay.method='xendit'$n$);
 definition:=pg_temp.retire_payment_replace(definition,$o$  if pay.method='paymongo' and nullif(p_payload->>'provider_refund_id','') is null then raise exception 'INVALID: confirmed provider refund required'; end if;
$o$,'');
 definition:=pg_temp.retire_payment_replace(definition,$o$  if pay.method='paymongo' and exists(select 1 from public.refunds where provider_refund_id=p_payload->>'provider_refund_id') then select to_jsonb(refunds.*) into result from public.refunds where provider_refund_id=p_payload->>'provider_refund_id'; return result; end if;
$o$,'');
 execute definition;
end $migration$;

do $migration$
declare definition text:=pg_get_functiondef('private.provider_refund(jsonb)'::regprocedure);
begin
 execute pg_temp.retire_payment_replace(definition,$o$pay.method not in ('paymongo','xendit')$o$,$n$pay.method<>'xendit'$n$);
end $migration$;

do $migration$
declare definition text:=pg_get_functiondef('private.checkout_result(text,jsonb)'::regprocedure);
begin
 definition:=pg_temp.retire_payment_replace(definition,$o$pay.method not in ('paymongo','xendit')$o$,$n$pay.method<>'xendit'$n$);
 definition:=pg_temp.retire_payment_replace(definition,$o$(case when pay.method='paymongo' then coalesce(p_payload->>'checkout_url','') !~ '^https://checkout\.paymongo\.com/' else coalesce(p_payload->>'checkout_url','') !~ '^https://(xen\.to|dev\.xen\.to|checkout\.xendit\.co|checkout-staging\.xendit\.co)/' end)$o$,$n$coalesce(p_payload->>'checkout_url','') !~ '^https://(xen\.to|dev\.xen\.to|checkout\.xendit\.co|checkout-staging\.xendit\.co)/'$n$);
 execute definition;
end $migration$;

drop function pg_temp.retire_payment_replace(text,text,text);
