-- Regression: punctuation and SQL-looking profile text remain data, not commands.
begin;
insert into auth.users(id,email,raw_user_meta_data,is_anonymous) values('12000000-0000-4000-8000-000000000001','injection-check@example.invalid','{}',false);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"12000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
update public.profiles set display_name=$payload$Robert'); DROP TABLE public.bookings; --$payload$ where id=auth.uid();
do $$ begin
 if (select display_name from public.profiles where id=auth.uid()) is distinct from $payload$Robert'); DROP TABLE public.bookings; --$payload$ then raise exception 'input not preserved as data'; end if;
 if to_regclass('public.bookings') is null then raise exception 'SQL injection modified schema'; end if;
 if (select role from public.profiles where id=auth.uid())<>'customer' then raise exception 'input escalated privileges'; end if;
end $$;
reset role;
select 'SQL-looking text safely stored as data; schema and roles intact' as result;
rollback;
