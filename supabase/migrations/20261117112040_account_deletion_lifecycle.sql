-- Keep historical UUIDs and financial/audit references; only Auth's delete
-- transaction may cross the final anonymization boundary.
select pg_advisory_xact_lock(7281941);
alter table public.profiles
 add column inactive_since timestamptz,
 add column deletion_requested_at timestamptz,
 add column delete_after timestamptz,
 add constraint customer_deletion_dates check (
  (deletion_requested_at is null and delete_after is null)
  or (role='customer' and not active and deletion_requested_at is not null and delete_after is not null));
update public.profiles set inactive_since=now() where not active and deleted_at is null;

create table private.account_deletion_jobs (
 user_id uuid primary key references public.profiles(id),
 role text not null check(role in ('customer','staff','admin')),
 authorized_by uuid references public.profiles(id), reason text,
 created_at timestamptz not null default now(),
 claim_id uuid, claimed_until timestamptz,
 attempts integer not null default 0,
 completed_at timestamptz,
 check ((claim_id is null)=(claimed_until is null))
);
create table private.account_lifecycle_emails (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id),
 recipient text, kind text not null check(kind in ('deactivated','deleted')),
 created_at timestamptz not null default now(), delete_after timestamptz,
 expires_at timestamptz not null default now()+interval '7 days',
 claim_id uuid, claimed_until timestamptz, attempts integer not null default 0,
 finished_at timestamptz, delivered boolean not null default false,
 check ((claim_id is null)=(claimed_until is null))
);
alter table private.account_deletion_jobs enable row level security;
alter table private.account_lifecycle_emails enable row level security;
revoke all on private.account_deletion_jobs,private.account_lifecycle_emails from public,anon,authenticated,service_role;
create index account_lifecycle_email_pending on private.account_lifecycle_emails(created_at) where finished_at is null;

create function private.require_lifecycle_service() returns void
language plpgsql set search_path='' as $$
begin
 if coalesce(auth.jwt()->>'role','')<>'service_role' then raise exception 'FORBIDDEN: service role required'; end if;
end $$;

create function private.check_customer_obligations(p_user_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.bookings b where b.customer_id=p_user_id and
   (b.status in ('pending','confirmed') or b.reconciliation_required or b.refund_requires_review
    or (b.status='completed' and private.paid(b.id)<b.total_centavos)
    or (b.status='cancelled' and b.refund_percent is not null and
      floor(private.paid(b.id)*b.refund_percent/100.0)>(select coalesce(sum(f.amount_centavos),0) from public.refunds f where f.booking_id=b.id)))) then
  raise exception 'CONFLICT: resolve active reservations, outstanding balances and pending refunds before deleting your account';
 end if;
 if exists(select 1 from public.payments p join public.bookings b on b.id=p.booking_id
   where b.customer_id=p_user_id and (p.status in ('creating','pending') or p.reconciliation_required))
 or exists(select 1 from public.cancellation_requests r join public.bookings b on b.id=r.booking_id
   where b.customer_id=p_user_id and r.status='pending') then
  raise exception 'CONFLICT: resolve pending payments, reconciliation and cancellation requests before deleting your account';
 end if;
end $$;

-- All app lifecycle functions acquire the existing global command lock before
-- touching profiles, then jobs. Ordinary operations activation cancels a job.
create function private.track_profile_inactivity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.inactive_since:=case when new.active then null else now() end;
 else
  if new.active is distinct from old.active then
   new.inactive_since:=case when new.active then null else now() end;
   if new.active and new.deletion_requested_at is not null then raise exception 'FORBIDDEN: use customer account recovery'; end if;
  end if;
  if (new.active and not old.active) or new.role is distinct from old.role then
   delete from private.account_deletion_jobs where user_id=new.id and completed_at is null;
  end if;
 end if;
 return new;
end $$;
create trigger track_profile_inactivity before insert or update on public.profiles
 for each row execute function private.track_profile_inactivity();

create function public.request_customer_deletion(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.profiles; recipient_email text;
begin
 perform private.require_lifecycle_service();
 perform pg_advisory_xact_lock(7281941);
 select * into p from public.profiles where id=p_user_id for update;
 if not found or p.role<>'customer' or p.deleted_at is not null then raise exception 'FORBIDDEN: active customer account required'; end if;
 if p.deletion_requested_at is not null and not p.active then
  return jsonb_build_object('deactivated',true,'delete_after',p.delete_after);
 end if;
 if not p.active then raise exception 'FORBIDDEN: active customer account required'; end if;
 perform private.check_customer_obligations(p_user_id);
 select email into recipient_email from auth.users where id=p_user_id;
 if not found then raise exception 'FORBIDDEN: Auth identity required'; end if;
 update public.profiles set active=false,deletion_requested_at=now(),delete_after=now()+interval '30 days'
  where id=p_user_id returning * into p;
 insert into private.account_deletion_jobs(user_id,role) values(p_user_id,'customer')
  on conflict(user_id) do update set role='customer',authorized_by=null,reason=null,created_at=now(),claim_id=null,claimed_until=null,attempts=0,completed_at=null;
 insert into private.account_lifecycle_emails(user_id,recipient,kind,delete_after)
  values(p_user_id,recipient_email,'deactivated',p.delete_after);
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
  values(p_user_id,'request_account_deletion','profiles',p_user_id,jsonb_build_object('delete_after',p.delete_after));
 return jsonb_build_object('deactivated',true,'delete_after',p.delete_after);
end $$;

create function public.restore_customer_account(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.profiles;
begin
 perform private.require_lifecycle_service();
 perform pg_advisory_xact_lock(7281941);
 select * into p from public.profiles where id=p_user_id for update;
 if not found or p.role<>'customer' or p.active or p.deleted_at is not null
  or p.deletion_requested_at is null or p.delete_after<=now()
  or not exists(select 1 from auth.users where id=p_user_id) then
  raise exception 'FORBIDDEN: account is not eligible for recovery';
 end if;
 delete from private.account_deletion_jobs where user_id=p_user_id;
 update private.account_lifecycle_emails set recipient=null,finished_at=now(),claim_id=null,claimed_until=null
  where user_id=p_user_id and finished_at is null and kind='deactivated';
 update public.profiles set active=true,deletion_requested_at=null,delete_after=null where id=p_user_id returning * into p;
 insert into public.audit_log(actor_id,action,entity_type,entity_id) values(p_user_id,'restore_account','profiles',p_user_id);
 return to_jsonb(p);
end $$;

create function public.request_operations_deletion(p_actor_id uuid,p_user_id uuid,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.profiles; job private.account_deletion_jobs; new_claim uuid:=gen_random_uuid();
begin
 perform private.require_lifecycle_service();
 perform pg_advisory_xact_lock(7281941);
 if p_actor_id=p_user_id or not exists(select 1 from public.profiles where id=p_actor_id and role='super_admin' and active and deleted_at is null) then
  raise exception 'FORBIDDEN: active Super Admin and another Staff or Admin account required';
 end if;
 if nullif(btrim(p_reason),'') is null or length(p_reason)>2000 then raise exception 'INVALID: audit reason required (maximum 2000 characters)'; end if;
 select * into p from public.profiles where id=p_user_id for update;
 if not found or p.role not in ('staff','admin') or p.deleted_at is not null then raise exception 'FORBIDDEN: only Staff and Admin accounts can be anonymized'; end if;
 if p.active or p.inactive_since is null or p.inactive_since>now()-interval '7 days' then
  raise exception 'CONFLICT: seven complete days of continuous inactivity required';
 end if;
 select * into job from private.account_deletion_jobs where user_id=p_user_id for update;
 if found and job.claimed_until>now() then raise exception 'CONFLICT: account deletion is already in progress'; end if;
 insert into private.account_deletion_jobs(user_id,role,authorized_by,reason,claim_id,claimed_until,attempts)
  values(p.id,p.role,p_actor_id,btrim(p_reason),new_claim,now()+interval '15 minutes',1)
  on conflict(user_id) do update set role=excluded.role,authorized_by=excluded.authorized_by,reason=excluded.reason,
   claim_id=excluded.claim_id,claimed_until=excluded.claimed_until,attempts=private.account_deletion_jobs.attempts+1,completed_at=null;
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
  values(p_actor_id,'authorize_account_anonymization','profiles',p.id,jsonb_build_object('reason',btrim(p_reason)));
 return jsonb_build_object('id',p.id,'role',p.role,'claim_id',new_claim);
end $$;

create function public.claim_account_deletions(p_limit integer default 25)
returns table(id uuid,role text,claim_id uuid)
language plpgsql security definer set search_path='' as $$
declare p public.profiles; job private.account_deletion_jobs; next_claim uuid; claimed integer:=0;
begin
 perform private.require_lifecycle_service();
 perform pg_advisory_xact_lock(7281941);
 -- Retention is independent of SMTP configuration. The deletion sweep always
 -- runs, including when the worker intentionally skips email delivery.
 update private.account_lifecycle_emails e set recipient=null,finished_at=now(),claim_id=null,claimed_until=null
  where e.finished_at is null and (e.expires_at<=now() or e.attempts>=5) and (e.claimed_until is null or e.claimed_until<=now());
 for p in select pr.* from public.profiles pr join private.account_deletion_jobs j on j.user_id=pr.id
  where pr.deleted_at is null and not pr.active and j.completed_at is null
   and (j.claimed_until is null or j.claimed_until<=now())
   and ((pr.role='customer' and pr.deletion_requested_at is not null and pr.delete_after<=now())
    or (pr.role in ('staff','admin') and pr.inactive_since<=now()-interval '7 days' and j.authorized_by is not null))
  -- A repeatedly failing identity must not monopolize every bounded sweep.
  order by j.attempts,j.created_at,pr.id for update of pr
 loop
  exit when claimed>=greatest(0,least(coalesce(p_limit,25),100));
  select * into job from private.account_deletion_jobs where user_id=p.id for update;
  if p.role='customer' then
   begin perform private.check_customer_obligations(p.id);
   exception when raise_exception then if sqlerrm like 'CONFLICT:%' then continue; else raise; end if; end;
  end if;
  next_claim:=gen_random_uuid();
  update private.account_deletion_jobs set claim_id=next_claim,claimed_until=now()+interval '15 minutes',attempts=attempts+1 where user_id=p.id;
  id:=p.id; role:=p.role; claim_id:=next_claim; claimed:=claimed+1; return next;
 end loop;
end $$;

create function public.finish_account_deletion(p_user_id uuid,p_claim_id uuid,p_success boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_lifecycle_service();
 perform pg_advisory_xact_lock(7281941);
 perform 1 from public.profiles where id=p_user_id for update;
 if p_success then
  -- The Auth trigger is the authority; an SDK success flag cannot complete a
  -- job unless the historical profile is final and the Auth identity is gone.
  update private.account_deletion_jobs j set completed_at=coalesce(completed_at,now()),claim_id=null,claimed_until=null
   where j.user_id=p_user_id and j.claim_id=p_claim_id
    and exists(select 1 from public.profiles p where p.id=p_user_id and p.deleted_at is not null)
    and not exists(select 1 from auth.users where id=p_user_id);
 else
  update private.account_deletion_jobs set claim_id=null,claimed_until=null where user_id=p_user_id and claim_id=p_claim_id and completed_at is null;
 end if;
end $$;

create function public.claim_lifecycle_emails(p_limit integer default 25)
returns table(id uuid,claim_id uuid,recipient text,kind text,created_at timestamptz,delete_after timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_lifecycle_service();
 update private.account_lifecycle_emails e set recipient=null,finished_at=now(),claim_id=null,claimed_until=null
  where e.finished_at is null and (e.expires_at<=now() or e.attempts>=5) and (e.claimed_until is null or e.claimed_until<=now());
 return query
 with candidates as (
  select e.id from private.account_lifecycle_emails e where e.finished_at is null and e.recipient is not null
   and e.expires_at>now() and e.attempts<5 and (e.claimed_until is null or e.claimed_until<=now())
   order by e.attempts,e.created_at,e.id limit greatest(0,least(coalesce(p_limit,25),100)) for update skip locked
 ), claimed as (
  update private.account_lifecycle_emails e set claim_id=gen_random_uuid(),claimed_until=now()+interval '15 minutes',attempts=e.attempts+1
   from candidates c where e.id=c.id returning e.*
 ) select e.id,e.claim_id,e.recipient,e.kind,e.created_at,e.delete_after from claimed e;
end $$;

create function public.finish_lifecycle_email(p_id uuid,p_claim_id uuid,p_success boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_lifecycle_service();
 update private.account_lifecycle_emails e set
  recipient=case when p_success or e.expires_at<=now() or e.attempts>=5 then null else e.recipient end,
  finished_at=case when p_success or e.expires_at<=now() or e.attempts>=5 then now() else null end,
  delivered=p_success,claim_id=null,claimed_until=null
  where e.id=p_id and e.claim_id=p_claim_id and e.finished_at is null;
end $$;

create or replace function private.delete_customer_identity() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.profiles; job private.account_deletion_jobs;
begin
 perform pg_advisory_xact_lock(7281941);
 select * into p from public.profiles where id=old.id for update;
 if not found or p.active or p.deleted_at is not null then raise exception 'FORBIDDEN: authorized inactive account required'; end if;
 select * into job from private.account_deletion_jobs where user_id=old.id for update;
 if not found or job.claim_id is null or job.claimed_until<=now() or job.completed_at is not null or job.role<>p.role then
  raise exception 'FORBIDDEN: a live account deletion claim is required';
 end if;
 if p.role='customer' then
  if p.deletion_requested_at is null or p.delete_after>now() then raise exception 'FORBIDDEN: customer recovery deadline has not passed'; end if;
  perform private.check_customer_obligations(old.id);
  -- Enqueue before Auth identity removal, in the same transaction.
  insert into private.account_lifecycle_emails(user_id,recipient,kind,delete_after) values(old.id,old.email,'deleted',p.delete_after);
  update public.profiles set display_name='Deleted customer',phone='',active=false,deleted_at=now() where id=old.id;
  update public.bookings set notes='',cancellation_reason=null,cancelled_reason=null where customer_id=old.id;
  update public.cancellation_requests set request_reason='Account deleted',decision_reason=case when decision_reason is null then null else 'Account deleted' end
   where booking_id in (select id from public.bookings where customer_id=old.id);
  update public.refunds set reason='Account deleted' where booking_id in (select id from public.bookings where customer_id=old.id);
 elsif p.role in ('staff','admin') then
  if job.authorized_by is null or nullif(btrim(job.reason),'') is null or p.inactive_since is null or p.inactive_since>now()-interval '7 days' then
   raise exception 'FORBIDDEN: authorized operations purge after seven days required';
  end if;
  update public.profiles set display_name='Former Staff Member',phone='',active=false,deleted_at=now() where id=old.id;
 else raise exception 'FORBIDDEN: account cannot be anonymized';
 end if;
 -- Invitation records carry duplicate personal data and must not recreate an
 -- operations identity. They are not financial/audit records.
 delete from private.user_provisioning where user_id=old.id or lower(email)=lower(old.email);
 update public.audit_log set details=private.scrub_deleted_customer_details(details)
  where actor_id=old.id or (entity_type in ('profiles','profile') and entity_id=old.id)
    or (p.role='customer' and (
      (entity_type='bookings' and entity_id in (select id from public.bookings where customer_id=old.id))
      or (entity_type='payments' and entity_id in (select x.id from public.payments x join public.bookings b on b.id=x.booking_id where b.customer_id=old.id))
      or (entity_type='refunds' and entity_id in (select x.id from public.refunds x join public.bookings b on b.id=x.booking_id where b.customer_id=old.id))
      or (entity_type='cancellation_requests' and entity_id in (select r.id from public.cancellation_requests r join public.bookings b on b.id=r.booking_id where b.customer_id=old.id))));
 insert into public.audit_log(actor_id,action,entity_type,entity_id,details)
  values(case when p.role='customer' then old.id else job.authorized_by end,'anonymize_account','profiles',old.id,
   case when p.role='customer' then '{}'::jsonb else jsonb_build_object('reason',job.reason) end);
 -- Completion occurs atomically with the Auth delete, even if the worker
 -- crashes before acknowledging. Its finish RPC is an idempotent follow-up.
 update private.account_deletion_jobs set completed_at=now() where user_id=old.id;
 return old;
end $$;

revoke all on function private.require_lifecycle_service(),private.check_customer_obligations(uuid),private.track_profile_inactivity(),
 public.request_customer_deletion(uuid),public.restore_customer_account(uuid),public.request_operations_deletion(uuid,uuid,text),
 public.claim_account_deletions(integer),public.finish_account_deletion(uuid,uuid,boolean),
 public.claim_lifecycle_emails(integer),public.finish_lifecycle_email(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.request_customer_deletion(uuid),public.restore_customer_account(uuid),public.request_operations_deletion(uuid,uuid,text),
 public.claim_account_deletions(integer),public.finish_account_deletion(uuid,uuid,boolean),
 public.claim_lifecycle_emails(integer),public.finish_lifecycle_email(uuid,uuid,boolean) to service_role;
