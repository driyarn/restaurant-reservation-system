begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('79000000-0000-4000-8000-000000000001','profile-name@example.test','{"display_name":"Legacy 123"}');
-- Existing labels must not prevent phone-only or lifecycle updates.
update public.profiles set phone='+639171234567' where id='79000000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"79000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
do $$
declare bad text; good text;
begin
 foreach bad in array array['Ana123','Ana!','Ana-Maria','O''Neil','Ana 😀','123','Ana ١','Ana Ⅰ','Ana Ⓐ','   ',U&'\0301Ana',U&'Ana \0301',repeat('A',101)] loop
  begin
   update public.profiles set display_name=bad where id='79000000-0000-4000-8000-000000000001';
   raise exception 'Invalid profile name accepted: %',bad;
  exception when check_violation then null;
  end;
 end loop;
 foreach good in array array['Prince','Ana Maria',U&'Jose\0301 Dela Cruz','李小龍','अमित कुमार',repeat('A',100)] loop
  update public.profiles set display_name=good where id='79000000-0000-4000-8000-000000000001';
  if not exists(select 1 from public.profiles where id='79000000-0000-4000-8000-000000000001' and display_name=good) then
   raise exception 'Valid profile name not saved: %',good;
  end if;
 end loop;
end $$;
reset role;
-- Account anonymization uses ordinary valid names and must remain possible.
update public.profiles set display_name='Deleted customer' where id='79000000-0000-4000-8000-000000000001';
rollback;
