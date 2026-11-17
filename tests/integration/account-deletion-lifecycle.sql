-- Synthetic identities only; never execute destructive lifecycle tests on live data.
begin;
do $$ begin
 if not exists(select 1 from public.profiles where id='77000000-0000-4000-8000-000000000001' and inactive_since>=now()-interval '1 minute' and inactive_since<=now()) then
  raise exception 'Pre-existing inactive account was backdated';
 end if;
end $$;
do $test$
declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); result jsonb; claim uuid; mail record; n integer;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into auth.users(id,email,raw_user_meta_data) values(c,'lifecycle-c@example.invalid','{"display_name":"Private Customer"}'),(s,'lifecycle-s@example.invalid','{"display_name":"Private Staff"}'),(a,'lifecycle-a@example.invalid','{}');
 update public.profiles set role='staff',active=false where id=s;
 update public.profiles set role='super_admin' where id=a;
 -- Missing lifecycle implementation is the intentional RED failure.
 result:=public.request_customer_deletion(c);
 if result->>'deactivated'<>'true' or (result->>'delete_after')::timestamptz<>now()+interval '30 days' then raise exception 'Incorrect grace period'; end if;
 if (select active from public.profiles where id=c) or (select inactive_since from public.profiles where id=s)<>now() then raise exception 'Deactivation/inactivity missing'; end if;
 if public.request_customer_deletion(c)<>result then raise exception 'Request retry changed deadline'; end if;
 if (select count(*) from public.claim_account_deletions(10))<>0 then raise exception 'Early purge claimed'; end if;
 begin delete from auth.users where id=c; raise exception 'TEST: early Auth deletion allowed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 if exists(select 1 from public.profiles where id=c) then raise exception 'Inactive stale JWT can read'; end if;
 begin perform public.app_command('create_booking','{}'); raise exception 'TEST: inactive stale JWT can write'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 execute 'reset role';
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 result:=public.restore_customer_account(c);
 if result->>'active'<>'true' or result->>'delete_after' is not null then raise exception 'Recovery failed'; end if;
 begin perform public.restore_customer_account(s); raise exception 'TEST: ordinary suspension restored'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 begin perform public.request_customer_deletion(s); raise exception 'TEST: staff customer deletion'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 -- All active bookings and outstanding balance/refund/payment obligations gate deactivation.
 insert into public.resources(id,label,capacity) values(room,'Lifecycle room',5);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,notes)
 values(b,c,c,'customer','table',room,now()-interval '3 days',now()-interval '2 days',2,'pending','Table',1000,1000,'lifecycle-booking','Private note');
 begin perform public.request_customer_deletion(c); raise exception 'TEST: active booking allowed'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.bookings set status='completed' where id=b;
 begin perform public.request_customer_deletion(c); raise exception 'TEST: balance allowed'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.bookings set total_centavos=0 where id=b;
 perform public.request_customer_deletion(c);
 update public.profiles set delete_after=now() where id=c;
 begin perform public.restore_customer_account(c); raise exception 'TEST: deadline recovery allowed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 select claim_id into claim from public.claim_account_deletions(10) where id=c;
 if claim is null then raise exception 'Due account not claimed'; end if;
 if exists(select 1 from public.claim_account_deletions(10) where id=c) then raise exception 'Live claim repeated'; end if;
 perform public.finish_account_deletion(c,gen_random_uuid(),false);
 if not exists(select 1 from private.account_deletion_jobs where user_id=c and claim_id=claim) then raise exception 'Wrong claim changed job'; end if;
 -- Auth transaction failure must roll back PII removal, outbox, and completion.
 begin delete from auth.users where id=c; raise exception 'rollback sentinel'; exception when others then if sqlerrm<>'rollback sentinel' then raise; end if; end;
 if not exists(select 1 from auth.users where id=c) or exists(select 1 from public.profiles where id=c and deleted_at is not null) then raise exception 'Failed deletion did not roll back'; end if;
 delete from auth.users where id=c;
 perform public.finish_account_deletion(c,claim,true);
 perform public.finish_account_deletion(c,claim,true);
 if exists(select 1 from auth.users where id=c) or not exists(select 1 from public.profiles where id=c and display_name='Deleted customer' and phone='' and deleted_at is not null and not active) then raise exception 'Customer anonymization missing'; end if;
 if not exists(select 1 from public.bookings where id=b and notes='' and total_centavos=0) then raise exception 'History lost or private note retained'; end if;
 begin update public.profiles set active=true where id=c; raise exception 'TEST: tombstone mutable'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 -- Seven complete days; activation restarts the clock and cancels cleanup.
 begin perform public.request_operations_deletion(a,s,'Approved fixture'); raise exception 'TEST: seven day wait bypassed'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 update public.profiles set inactive_since=now()-interval '7 days' where id=s;
 begin perform public.request_operations_deletion(s,s,'Self'); raise exception 'TEST: self delete allowed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 begin perform public.request_operations_deletion(a,a,'Super Admin'); raise exception 'TEST: Super Admin delete allowed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 begin perform public.request_operations_deletion(a,s,' '); raise exception 'TEST: no reason allowed'; exception when others then if sqlerrm not like 'INVALID:%' then raise; end if; end;
 result:=public.request_operations_deletion(a,s,'Approved fixture');
 if result->>'id'<>s::text or result->>'role'<>'staff' or result->>'claim_id' is null then raise exception 'Operations claim response missing'; end if;
 update public.profiles set active=true where id=s;
 if (select inactive_since from public.profiles where id=s) is not null then raise exception 'Activation did not reset clock'; end if;
 begin delete from auth.users where id=s; raise exception 'TEST: activation did not cancel claim'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 update public.profiles set active=false where id=s;
 if (select inactive_since from public.profiles where id=s)<>now() then raise exception 'Reactivation clock not restarted'; end if;
 update public.profiles set inactive_since=now()-interval '7 days' where id=s;
 result:=public.request_operations_deletion(a,s,'Approved fixture');
 delete from auth.users where id=s;
 perform public.finish_account_deletion(s,(result->>'claim_id')::uuid,true);
 if not exists(select 1 from public.profiles where id=s and display_name='Former Staff Member' and deleted_at is not null) then raise exception 'Operations anonymization missing'; end if;
 if not exists(select 1 from public.audit_log where actor_id=a and entity_id=s and action='anonymize_account' and details->>'reason'='Approved fixture') then raise exception 'Deletion audit missing'; end if;
 -- Delivery acknowledges a specific claim and removes personal addresses.
 n:=0;
 for mail in select * from public.claim_lifecycle_emails(100) loop
  n:=n+1;
  if mail.recipient<>'lifecycle-c@example.invalid' or mail.kind not in ('deactivated','deleted') then raise exception 'Wrong mail'; end if;
  perform public.finish_lifecycle_email(mail.id,gen_random_uuid(),true);
  if not exists(select 1 from private.account_lifecycle_emails where id=mail.id and recipient is not null) then raise exception 'Wrong claim acknowledged mail'; end if;
  perform public.finish_lifecycle_email(mail.id,mail.claim_id,true);
  perform public.finish_lifecycle_email(mail.id,mail.claim_id,true);
  if exists(select 1 from private.account_lifecycle_emails where id=mail.id and recipient is not null) then raise exception 'Delivered address retained'; end if;
 end loop;
 if n<2 then raise exception 'Lifecycle confirmation emails missing'; end if;
 -- Retention must run even if SMTP is absent and only deletion claims run.
 insert into private.account_lifecycle_emails(user_id,recipient,kind,expires_at)
  values(a,'expired@example.invalid','deleted',now()-interval '1 second');
 perform public.claim_account_deletions(0);
 if exists(select 1 from private.account_lifecycle_emails where recipient='expired@example.invalid') then raise exception 'Expired recipient retained without SMTP'; end if;
 -- Five failed delivery attempts retire personal recipient data.
 insert into private.account_lifecycle_emails(user_id,recipient,kind) values(a,'failure@example.invalid','deleted');
 for n in 1..5 loop
  select * into mail from public.claim_lifecycle_emails(100) where recipient='failure@example.invalid';
  if mail.id is null then raise exception 'Retry was not available'; end if;
  perform public.finish_lifecycle_email(mail.id,mail.claim_id,false);
 end loop;
 if exists(select 1 from private.account_lifecycle_emails where recipient='failure@example.invalid') then raise exception 'Exhausted recipient retained'; end if;
 if has_function_privilege('authenticated','public.request_customer_deletion(uuid)','EXECUTE') or has_function_privilege('anon','public.restore_customer_account(uuid)','EXECUTE') or has_function_privilege('authenticated','public.claim_account_deletions(integer)','EXECUTE') then raise exception 'Service RPC privileges leaked'; end if;
end $test$;
do $retry$
declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); old_claim uuid; new_claim uuid; response jsonb;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 insert into auth.users(id,email) values(c,'retry-c@example.invalid'),(s,'retry-admin@example.invalid'),(a,'retry-super@example.invalid');
 update public.profiles set role='super_admin' where id=a;
 update public.profiles set role='admin',active=false where id=s;
 perform public.request_customer_deletion(c);
 update public.profiles set delete_after=now() where id=c;
 select claim_id into old_claim from public.claim_account_deletions(100) where id=c;
 perform public.finish_account_deletion(c,old_claim,true);
 if exists(select 1 from private.account_deletion_jobs where user_id=c and completed_at is not null) then raise exception 'False success finished live identity'; end if;
 -- Eligibility is rechecked in Auth's delete transaction after a claim.
 insert into public.resources(id,label,capacity) values(room,'Retry room',5);
 insert into public.bookings(id,customer_id,created_by,source,kind,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key)
 values(b,c,c,'customer','table',room,now()-interval '3 days',now()-interval '2 days',2,'completed','Table',1000,1000,'lifecycle-recheck');
 begin delete from auth.users where id=c; raise exception 'TEST: late obligation bypassed'; exception when others then if sqlerrm not like 'CONFLICT:%' then raise; end if; end;
 perform public.finish_account_deletion(c,old_claim,false);
 if exists(select 1 from public.claim_account_deletions(100) where id=c) then raise exception 'Unresolved due account claimed'; end if;
 update public.bookings set total_centavos=0 where id=b;
 select claim_id into old_claim from public.claim_account_deletions(100) where id=c;
 update private.account_deletion_jobs set claimed_until=now()-interval '1 second' where user_id=c;
 begin delete from auth.users where id=c; raise exception 'TEST: expired claim authorized Auth delete'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 select claim_id into new_claim from public.claim_account_deletions(100) where id=c;
 if new_claim is null or new_claim=old_claim then raise exception 'Expired lease not reclaimed'; end if;
 perform public.finish_account_deletion(c,old_claim,false);
 if not exists(select 1 from private.account_deletion_jobs where user_id=c and claim_id=new_claim) then raise exception 'Stale finish erased new claim'; end if;
 -- Recovery cancels a claimed job; stale workers cannot remove restored Auth.
 update public.profiles set delete_after=now()+interval '1 day' where id=c;
 perform public.restore_customer_account(c);
 if exists(select 1 from private.account_deletion_jobs where user_id=c) then raise exception 'Recovery retained purge job'; end if;
 begin delete from auth.users where id=c; raise exception 'TEST: recovered Auth removed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
 -- Staff authorization survives a retry and supports Admin as well as Staff.
 update public.profiles set inactive_since=now()-interval '7 days' where id=s;
 response:=public.request_operations_deletion(a,s,'Admin cleanup');
 update public.profiles set role='staff' where id=s;
 if exists(select 1 from private.account_deletion_jobs where user_id=s and completed_at is null) then raise exception 'Role change retained old purge authorization'; end if;
 update public.profiles set role='admin' where id=s;
 response:=public.request_operations_deletion(a,s,'Admin cleanup');
 perform public.finish_account_deletion(s,(response->>'claim_id')::uuid,false);
 select claim_id into new_claim from public.claim_account_deletions(100) where id=s;
 if new_claim is null then raise exception 'Authorized operations failure was not retryable'; end if;
 delete from auth.users where id=s;
 if not exists(select 1 from public.profiles where id=s and role='admin' and deleted_at is not null and display_name='Former Staff Member') then raise exception 'Admin anonymization missing'; end if;
 -- Even a forged service JWT claim is insufficient without EXECUTE privileges.
 execute 'set local role authenticated';
 begin perform public.request_customer_deletion(c); raise exception 'TEST: client could invoke lifecycle service'; exception when insufficient_privilege then null; end;
 execute 'reset role';
 perform set_config('request.jwt.claims','{"role":"authenticated"}',true);
 begin perform public.claim_account_deletions(1); raise exception 'TEST: nonservice claim allowed'; exception when others then if sqlerrm not like 'FORBIDDEN:%' then raise; end if; end;
end $retry$;
do $fairness$
declare users uuid[]:='{}'; c uuid; chosen record; n integer;
begin
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 -- Five older accounts fail their first Auth attempt. The next bounded batch
 -- must still reach the sixth due account before retrying those failures.
 for n in 1..6 loop
  c:=gen_random_uuid(); users:=array_append(users,c);
  insert into auth.users(id,email) values(c,'fairness-'||n||'@example.invalid');
  perform public.request_customer_deletion(c);
  update public.profiles set delete_after=now() where id=c;
  update private.account_deletion_jobs set created_at=now()-make_interval(days=>7-n) where user_id=c;
 end loop;
 for chosen in select * from public.claim_account_deletions(5) loop
  perform public.finish_account_deletion(chosen.id,chosen.claim_id,false);
 end loop;
 if (select attempts from private.account_deletion_jobs where user_id=users[6])<>0 then raise exception 'Fairness fixture did not leave sixth account unattempted'; end if;
 select * into chosen from public.claim_account_deletions(1);
 if chosen.id is distinct from users[6] then raise exception 'Repeated failures starve unattempted due accounts'; end if;
 -- Email attempts are bounded, but fresh confirmation mail should also get
 -- a first attempt before repeatedly failed older recipients consume a batch.
 update private.account_lifecycle_emails set finished_at=now(),recipient=null,claim_id=null,claimed_until=null where finished_at is null;
 for n in 1..3 loop
  insert into private.account_lifecycle_emails(user_id,recipient,kind,created_at)
   values(users[n],'fair-mail-'||n||'@example.invalid','deleted',now()-make_interval(hours=>4-n));
 end loop;
 for chosen in select * from public.claim_lifecycle_emails(2) loop
  perform public.finish_lifecycle_email(chosen.id,chosen.claim_id,false);
 end loop;
 select * into chosen from public.claim_lifecycle_emails(1);
 if chosen.recipient is distinct from 'fair-mail-3@example.invalid' then raise exception 'Repeated email failures starve unattempted recipients'; end if;
end $fairness$;
rollback;
