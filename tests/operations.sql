-- Run on the disposable CI database only.
\set cid 'a0000000-0000-0000-0000-000000000001'
\set bob '00000000-0000-0000-0000-000000000006'
\set alice '00000000-0000-0000-0000-000000000002'
\set owner '00000000-0000-0000-0000-000000000001'
\set other '00000000-0000-0000-0000-000000000004'
reset role;
update public.members set active=true,role='staff' where user_id in (:'bob',:'alice') and company_id=:'cid';
update public.companies set settings=settings||'{"attendance":{"geo":true,"lat":4.17,"lon":73.5,"radius":150,"grace":3}}' where id=:'cid';
select clock_timestamp() at time zone 'Indian/Maldives' as stamp \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'cid',:'bob',(:'stamp'::timestamp-interval '1 hour')::date,(:'stamp'::timestamp-interval '1 hour')::time,
 (:'stamp'::timestamp+interval '1 hour')::time,'Location') returning id as work \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'cid',:'alice','2098-01-05','08:00','16:00','Morning') returning id as first \gset
insert into public.shifts(company_id,user_id,day,start_time,end_time,label)
 values(:'cid',:'bob','2098-01-06','16:00','22:00','Evening') returning id as second \gset
set role authenticated;
select set_config('request.jwt.claim.sub',:'bob',false);
select test.denied(format('select public.shiftmv_punch_internal(%L,%L,1)',:'work','in'),'permission denied');
select test.denied(format('select public.record_attendance(%L,%L,1)',:'work','in'),'precise location');
select test.denied(format('select public.record_attendance(%L,%L,1,4.17,73.5,300)',:'work','in'),'precise location');
select test.denied(format('select public.record_attendance(%L,%L,1,4.20,73.5,10)',:'work','in'),'Outside');
select public.record_attendance(:'work','in',1,4.17,73.5,10);
select public.record_attendance(:'work','out',2);
select test.assert((select site_verified and attendance_grace=3 from public.shifts where id=:'work'),'Location verified and rules frozen');
select test.denied('select * from public.shiftmv_alerts','permission denied');
select test.denied('select * from public.shiftmv_swaps','permission denied');
select test.assert(jsonb_array_length(public.shiftmv_inbox()->'alerts')>=2,'Roster alerts');
select set_config('request.jwt.claim.sub',:'alice',false);
select test.denied(format('select public.shiftmv_swap(%L,%L,null,%L,%L)',:'cid','request',:'first',:'other'),'Two active staff');
select public.shiftmv_swap(:'cid','request',null,:'first',:'bob');
select public.shiftmv_inbox()#>>'{swaps,0,id}' as swap \gset
select set_config('request.jwt.claim.sub',:'other',false);
select test.assert(jsonb_array_length(public.shiftmv_inbox()->'swaps')=0,'Other company isolation');
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','approve',:'swap'),'Active membership');
select set_config('request.jwt.claim.sub',:'bob',false);
select public.shiftmv_swap(:'cid','offer',:'swap',:'second');
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','confirm',:'swap'),'not permitted');
select set_config('request.jwt.claim.sub',:'alice',false);
select public.shiftmv_swap(:'cid','confirm',:'swap');
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','approve',:'swap'),'not permitted');
reset role;
insert into public.leave_requests(company_id,user_id,kind,starts_on,ends_on,status) values(:'cid',:'bob','annual','2098-01-05','2098-01-05','approved') returning id as leave_id \gset
set role authenticated;
select set_config('request.jwt.claim.sub',:'owner',false);
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','approve',:'swap'),'approved leave');
select test.assert((select count(*)=2 from public.shifts where id in (:'first',:'second')),'Failed swap keeps both shifts');
reset role;
update public.leave_requests set status='cancelled' where id=:'leave_id';
set role authenticated;
select public.save_shift(:'cid',:'alice','2098-01-06','08:00','15:00','Conflict',0);
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','approve',:'swap'),'changed elsewhere');
select public.delete_shift(id,version) from public.shifts where day='2098-01-06' and user_id=:'alice';
select public.shiftmv_swap(:'cid','approve',:'swap');
select test.assert((select count(*)=2 from public.shifts where (day='2098-01-06' and user_id=:'alice') or (day='2098-01-05' and user_id=:'bob')),'Both shifts exchanged');
select test.denied(format('select public.shiftmv_swap(%L,%L,%L)',:'cid','approve',:'swap'),'closed');
select id as replacement from public.shifts where user_id=:'alice' and day='2098-01-06' \gset
select set_config('request.jwt.claim.sub',:'alice',false);
select public.shiftmv_swap(:'cid','request',null,:'replacement',:'bob');
select set_config('request.jwt.claim.sub',:'owner',false);
select public.delete_shift(:'replacement',1);
select test.assert(public.shiftmv_inbox()#>>'{swaps,0,status}'='expired','Roster edit expires request');
select test.assert(exists(select 1 from jsonb_array_elements(public.shiftmv_inbox()->'alerts') n where n->>'message' like 'Leave %'),'Manager leave notification');
reset role;
