-- Isolated database only. All fixtures and mutations roll back.
begin;
do $test$
declare
 c uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); room uuid:=gen_random_uuid(); small uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); chef uuid:=gen_random_uuid(); celebration uuid:=gen_random_uuid(); legacy uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid();
 b jsonb; q jsonb; saved uuid; legacy_booking uuid:=gen_random_uuid(); start_time timestamptz:=now()+interval '5 days';
begin
 insert into auth.users(id,email,is_anonymous) values(c,c||'@example.invalid',false),(staff,staff||'@example.invalid',false);
 update public.profiles set role='staff' where id=staff;
 insert into public.resources(id,label,kind,capacity) values(room,'Pricing test room','private_room',40),(small,'Small pricing room','private_room',20);
 insert into public.packages(id,title,unit_price_centavos,min_guests,max_guests,published,pricing_model,full_price_centavos,included_guests)
 values(p,'Season Tasting',200000,1,30,true,'flat',1000000,30),
 (chef,'Chef''s Table',150000,2,12,true,'flat',2000000,12),
 (celebration,'Private Celebration',250000,4,40,true,'flat',3000000,40),
 (legacy,'Custom legacy',12345,2,20,true,'per_guest',null,null);
 insert into public.events(id,package_id,title,starts_at,ends_at,capacity,published,admission_price_centavos)
 values(ev,p,'Independent event',start_time,start_time+interval '2 hours',50,true,87654);
 insert into public.bookings(id,customer_id,created_by,source,kind,package_id,resource_id,starts_at,ends_at,guests,status,package_title,unit_price_centavos,total_centavos,idempotency_key,pricing_min_guests,pricing_max_guests)
 values(legacy_booking,c,c,'customer','package',p,room,start_time+interval '10 days',start_time+interval '10 days 2 hours',3,'pending','Original Season',11111,33333,'legacy-pricing',1,30);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 -- Direct authenticated RPC calls must reject edit-only input on creation.
 -- Both a real saved ID and JSON null count as supplied edit-only fields.
 for q in select jsonb_build_object('id',legacy_booking) union all select '{"id":null}'::jsonb loop
  begin
   perform public.app_command('create_booking',jsonb_build_object('kind','package','package_id',p,'resource_id',room,'starts_at',start_time+interval '2 days','guests',30,'idempotency_key','reject-edit-id')||q);
   raise exception 'TEST: create_booking accepted edit-only id';
  exception when others then
   if sqlerrm<>'INVALID: id is only allowed when editing a booking' then raise; end if;
  end;
 end loop;
 q:=public.booking_quote(jsonb_build_object('kind','package','package_id',chef,'resource_id',room,'starts_at',start_time,'guests',12));
 if (q->>'total_centavos')::integer<>2000000 then raise exception 'Chef base price incorrect'; end if;
 q:=public.booking_quote(jsonb_build_object('kind','package','package_id',celebration,'resource_id',room,'starts_at',start_time,'guests',40));
 if (q->>'total_centavos')::integer<>3000000 then raise exception 'Celebration base price incorrect'; end if;
 b:=public.app_command('create_booking',jsonb_build_object('kind','package','package_id',p,'resource_id',room,'starts_at',start_time,'guests',30,'idempotency_key','flat-base'));
 saved:=(b->>'id')::uuid;
 if (b->>'total_centavos')::integer<>1000000 or b->>'pricing_model'<>'flat' then raise exception 'Season base price/snapshot incorrect'; end if;
 b:=public.app_command('update_booking',jsonb_build_object('id',saved,'guests',32));
 if (b->>'total_centavos')::integer<>1200000 or (b->>'extra_guest_count')::integer<>2 then raise exception 'Two extras must add exactly 200000'; end if;
 begin
  perform public.booking_quote(jsonb_build_object('kind','package','package_id',p,'resource_id',small,'starts_at',start_time,'guests',30));
  raise exception 'TEST: insufficient capacity accepted';
 exception when others then if sqlerrm not like 'INVALID: resource%' then raise; end if; end;
 begin
  perform public.booking_quote(jsonb_build_object('kind','package','package_id',celebration,'resource_id',room,'starts_at',start_time,'guests',41));
  raise exception 'TEST: celebration extras exceeded actual room capacity';
 exception when others then if sqlerrm not like 'INVALID: resource%' then raise; end if; end;
 b:=public.app_command('update_booking',jsonb_build_object('id',legacy_booking,'guests',4));
 if (b->>'total_centavos')::integer<>44444 or b->>'package_title'<>'Original Season' then raise exception 'Legacy edit lost saved perguest rate or title'; end if;
 q:=public.booking_quote(jsonb_build_object('kind','package','package_id',legacy,'resource_id',room,'starts_at',start_time,'guests',3));
 if (q->>'total_centavos')::integer<>37035 or q->>'pricing_model'<>'per_guest' then raise exception 'Custom legacy pricing changed'; end if;
 b:=public.app_command('create_booking',jsonb_build_object('kind','event','event_id',ev,'guests',2,'idempotency_key','independent-event'));
 if (b->>'total_centavos')::integer<>175308 then raise exception 'Event must use its independent admission rate without flat package bounds'; end if;
 begin
  perform public.app_command('create_booking',jsonb_build_object('kind','package','package_id',chef,'resource_id',room,'starts_at',now()+interval '1 minute','guests',12,'idempotency_key','same-day'));
  raise exception 'TEST: same-day customer package accepted';
 exception when others then if sqlerrm not like 'INVALID: private packages%' then raise; end if; end;
 begin
  perform public.app_command('update_booking',jsonb_build_object('id',saved,'starts_at',now()+interval '1 minute'));
  raise exception 'TEST: changed date accepted same-day package';
 exception when others then if sqlerrm not like 'INVALID: private packages%' then raise; end if; end;
 execute 'reset role';
 -- Saved flat price must survive an explicit catalog reprice as well.
 update public.packages set full_price_centavos=9999999,included_guests=39 where id=p;
 b:=public.app_command('update_booking',jsonb_build_object('id',saved,'guests',31));
 if (b->>'total_centavos')::integer<>1100000 or (b->>'included_guests')::integer<>30 then raise exception 'Saved flat terms changed with catalog'; end if;
 if not private.package_date_allowed('2030-01-01 16:00+00','2030-01-01 15:59+00')
 or private.package_date_allowed('2030-01-01 16:01+00','2030-01-01 16:00+00') then raise exception 'Manila midnight date boundary incorrect'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated')::text,true);
 q:=public.booking_quote(jsonb_build_object('kind','package','package_id',chef,'resource_id',room,'starts_at',now()+interval '1 minute','guests',12));
 if (q->>'total_centavos')::integer<>2000000 then raise exception 'Staff-assisted same-day quote changed'; end if;
 -- All dashboard counts, including tickets, use the same kind scope.
 q:=public.app_read('summary','{"kind":"package"}');
 if (q->>'bookings')::integer<>2 or (q->>'tickets')::integer<>0 then raise exception 'Dashboard kind scope incorrect: %',q; end if;
end $test$;
rollback;
select 'flat package pricing, legacy edits, event admission, date boundaries and kind scope verified' as result;

