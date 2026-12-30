-- Test platform subscription access in the disposable database only.
\set viewer '00000000-0000-0000-0000-000000000007'
\set company 'a0000000-0000-0000-0000-000000000001'
select test.assert((select user_id='00000000-0000-0000-0000-000000000001' from public.shiftmv_subscription_reader),'Setup bound to the intended user');
delete from public.shiftmv_subscription_reader;
insert into auth.users values (:'viewer','viewer@example.com',null);
insert into public.shiftmv_subscriptions(company_id,plan,status,expires_on)
 values(:'company','Test plan','active',(now() at time zone 'Indian/Maldives')::date-1);
set role anon;
select test.denied('select public.can_view_subscriptions()','permission denied');
select test.denied('select * from public.list_shiftmv_subscriptions()','permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select test.assert(not public.can_view_subscriptions(),'Company owner has no platform access');
select test.denied('select * from public.list_shiftmv_subscriptions()','Subscription read access required');
select test.denied('select * from public.shiftmv_subscription_reader','permission denied');
select test.denied('insert into public.shiftmv_subscription_reader(user_id) values(auth.uid())','permission denied');
select test.denied('select * from public.shiftmv_subscriptions','permission denied');
reset role;
insert into public.shiftmv_subscription_reader(user_id) values(:'viewer');
set role authenticated;
select set_config('request.jwt.claim.sub',:'viewer',false);
select test.assert(not public.can_view_subscriptions(),'Email confirmation required');
reset role;
update auth.users set email_confirmed_at=now() where id=:'viewer';
set role authenticated;
select test.assert(public.can_view_subscriptions(),'Verified reader accepted');
select test.assert((select count(*)=0 from public.companies),'Reader gains no company membership');
select test.assert((select count(*)=2 from public.list_shiftmv_subscriptions()),'Includes both registered companies');
select test.assert((select status='expired' from public.list_shiftmv_subscriptions() where company_id=:'company'),'Expired by Maldives date');
select test.assert((select status='unrecorded' from public.list_shiftmv_subscriptions(:'company')),'Missing is distinct from expired');
select test.denied('update public.shiftmv_subscriptions set status=''active''','permission denied');
reset role;
update public.shiftmv_subscriptions set expires_on=(now() at time zone 'Indian/Maldives')::date where company_id=:'company';
set role authenticated;
select test.assert((select status='active' from public.list_shiftmv_subscriptions() where company_id=:'company'),'Final day included');
reset role;
delete from public.shiftmv_subscription_reader where user_id=:'viewer';
set role authenticated;
select test.denied('select * from public.list_shiftmv_subscriptions()','Subscription read access required');
reset role;