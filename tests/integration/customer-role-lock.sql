-- Run as postgres on a dedicated test project. Everything rolls back.
begin;
do $test$
declare
  admin_id uuid := gen_random_uuid();
  customer_id uuid := gen_random_uuid();
  staff_id uuid := gen_random_uuid();
  requested_role text;
  result jsonb;
begin
  insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values
    (admin_id,admin_id || '@example.invalid','{}',false),
    (customer_id,customer_id || '@example.invalid','{}',false),
    (staff_id,staff_id || '@example.invalid','{}',false);
  update public.profiles set role='admin' where id=admin_id;
  update public.profiles set role='staff' where id=staff_id;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  execute 'set local role authenticated';

  foreach requested_role in array array['staff','admin'] loop
    begin
      perform public.app_command('update_user',jsonb_build_object(
        'id',customer_id,'role',requested_role,'active',false,'reason','Verify role lock'));
      raise exception 'Customer role change was accepted';
    exception when raise_exception then
      if sqlerrm <> 'FORBIDDEN: customer roles cannot be changed' then raise; end if;
    end;
  end loop;

  if not exists(select 1 from public.profiles where id=customer_id and role='customer' and active) then
    raise exception 'Rejected update modified the customer';
  end if;
  result := public.app_command('update_user',jsonb_build_object(
    'id',customer_id,'active',false,'reason','Verify access updates'));
  if result->>'role' is distinct from 'customer' or result->>'active' is distinct from 'false' then
    raise exception 'Customer access update did not preserve the role';
  end if;
  result := public.app_command('update_user',jsonb_build_object(
    'id',staff_id,'role','admin','reason','Verify staff role changes'));
  if result->>'role' is distinct from 'admin' then
    raise exception 'Staff role change was rejected';
  end if;
end
$test$;
rollback;
select 'customer role lock verified' as result;
