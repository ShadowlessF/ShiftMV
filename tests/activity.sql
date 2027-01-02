\set a 'a0000000-0000-0000-0000-000000000001'
\set b 'b0000000-0000-0000-0000-000000000001'
\set staff '00000000-0000-0000-0000-000000000002'
\set owner '00000000-0000-0000-0000-000000000001'
\set viewer '00000000-0000-0000-0000-000000000007'
\set sid '10000000-0000-0000-0000-000000000002'
\set osid '10000000-0000-0000-0000-000000000001'
\set vsid '10000000-0000-0000-0000-000000000007'
update public.members set active=true where user_id=:'staff';
insert into auth.sessions values(:'sid',:'staff','iPhone Safari/17'),(:'osid',:'owner','Windows Chrome/123'),(:'vsid',:'viewer','Macintosh Safari/18');
set role anon;
select test.denied('select public.shiftmv_activity_report(null)','permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub',:'staff',false),set_config('request.jwt.claim.session_id',:'sid',false);
select public.shiftmv_touch(:'a');
select public.shiftmv_touch(:'a');
select test.denied('select * from public.shiftmv_visits','permission denied');
select test.denied('select public.shiftmv_password_attempt(null)','permission denied');
select test.denied(format('select public.shiftmv_activity_report(%L)',:'a'),'Activity access required');
select test.denied(format('select public.shiftmv_touch(%L)',:'b'),'Active membership required');
reset role;
set role supabase_auth_admin;
select public.shiftmv_password_attempt(jsonb_build_object('user_id',:'staff','valid',true));
select public.shiftmv_password_attempt(jsonb_build_object('user_id',:'staff','valid',false));
reset role;
select test.assert((select count(*)=1 from public.shiftmv_auth_failures),'Only incorrect passwords logged');
set role authenticated;
select set_config('request.jwt.claim.sub',:'owner',false),set_config('request.jwt.claim.session_id',:'osid',false);
select test.denied('select public.shiftmv_activity_report(null)','Activity access required');
select test.denied(format('select public.shiftmv_activity_report(%L)',:'b'),'Activity access required');
select test.assert(jsonb_array_length(public.shiftmv_activity_report(:'a','login')->'events')=1,'No duplicate login');
select test.assert(public.shiftmv_activity_report(:'a','login')#>>'{events,0,detail}'='Mobile · Safari','Only device class and browser');
select test.assert(public.shiftmv_activity_report(:'a')::text not like '%'||:'sid'||'%','No session ID');
select test.assert(public.shiftmv_activity_report(:'a')#>>'{team,0,online}'='true','Online after heartbeat');
select test.assert(jsonb_array_length(public.shiftmv_activity_report(:'a','failed')->'events')=1,'Manager sees own company failures');
select test.assert(jsonb_array_length(public.shiftmv_activity_report(:'a','attendance')->'events')>=2,'Attendance log');
select public.save_shift(:'a',:'staff','2099-08-05','09:00','13:00','Audit',0);
select public.delete_shift(id,version) from public.shifts where day='2099-08-05';
select test.assert(exists(select 1 from public.activity where actor_id=:'owner' and description like 'Shift removed%'),'Deletion attributed');
select set_config('request.jwt.claim.sub',:'staff',false),set_config('request.jwt.claim.session_id',:'sid',false);
select public.shiftmv_touch(:'a',true);
reset role;
delete from auth.sessions where id=:'sid';
set role authenticated;
select test.denied(format('select public.shiftmv_touch(%L)',:'a'),'Active session required');
select set_config('request.jwt.claim.sub',:'viewer',false),set_config('request.jwt.claim.session_id',:'vsid',false);
select test.assert(jsonb_array_length(public.shiftmv_activity_report(null)->'companies')=2,'Platform scope');
select test.assert(jsonb_array_length(public.shiftmv_activity_report(null,'logout')->'events')=1,'Verified logout');
select test.assert(not public.can_view_subscriptions(),'No subscription privileges');
reset role;
delete from public.shiftmv_activity_reader;
set role authenticated;
select test.denied('select public.shiftmv_activity_report(null)','Activity access required');
reset role;
