-- Run after tests/database.sql, in the disposable CI database only.
\set company 'a0000000-0000-0000-0000-000000000001'
\set worker '00000000-0000-0000-0000-000000000002'
select clock_timestamp() at time zone 'Indian/Maldives' as local_now \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'company',:'worker',(:'local_now'::timestamp-interval '2 hours')::date,
 (:'local_now'::timestamp-interval '2 hours')::time,(:'local_now'::timestamp+interval '2 hours')::time,'Active')
 returning id as current_id \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'company',:'worker',:'local_now'::date+3,'08:00','15:00','Future') returning id as future_id \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'company',:'worker',:'local_now'::date-3,'22:00','06:00','Past') returning id as past_id \gset
set role anon;
select test.denied(format('select public.record_attendance(%L,%L,1)',:'current_id','in'),'permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
select test.assert((select count(*)=0 from public.shifts where id=:'current_id'),'Cross-company isolation');
select test.denied(format('select public.record_attendance(%L,%L,1)',:'current_id','in'),'unavailable');
select set_config('request.jwt.claim.sub',:'worker',false);
select test.denied(format('update public.shifts set checked_in_at=now() where id=%L',:'current_id'),'permission denied');
select test.denied(format('select public.record_attendance(%L,%L,1)',:'current_id','out'),'Check in first');
select test.denied(format('select public.record_attendance(%L,%L,1)',:'future_id','in'),'not started');
select test.denied(format('select public.record_attendance(%L,%L,1)',:'past_id','in'),'has ended');
select public.record_attendance(:'current_id','in',1);
select test.denied(format('select public.record_attendance(%L,%L,1)',:'current_id','in'),'Shift changed');
select test.denied(format('select public.record_attendance(%L,%L,2)',:'current_id','in'),'Already checked in');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select test.assert((select checked_in_at is not null and checked_out_at is null from public.shifts where id=:'current_id'),'Manager sees attendance');
select test.denied(format('select public.record_attendance(%L,%L,2)',:'current_id','out'),'unavailable');
select test.denied(format('select public.delete_shift(%L,2)',:'current_id'),'recorded attendance');
select set_config('request.jwt.claim.sub',:'worker',false);
select public.record_attendance(:'current_id','out',2);
select test.assert((select checked_out_at>=checked_in_at and version=3 from public.shifts where id=:'current_id'),'Clock times saved');
select test.denied(format('select public.record_attendance(%L,%L,3)',:'current_id','out'),'Already checked out');
reset role;
select test.denied(format('update public.shifts set label=%L where id=%L','Change',:'current_id'),'recorded attendance');
update public.members set active=false where user_id=:'worker' and company_id=:'company';
set role authenticated;
select test.denied(format('select public.record_attendance(%L,%L,1)',:'future_id','in'),'Active membership required');
reset role;
