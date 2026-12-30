\set ON_ERROR_STOP on
-- Tests use a disposable Postgres database and mocked auth.uid, not production data.
create schema test;
create function test.assert(ok boolean,message text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'ASSERTION FAILED: %',message;end if;end $$;
create function test.denied(query text,pattern text) returns void language plpgsql as $$
begin
 begin execute query;
 exception when others then
  if position(pattern in sqlerrm)>0 then return;end if;
  raise exception 'Wrong error: %, expected %',sqlerrm,pattern;
 end;
 raise exception 'Expected operation to be denied: %',query;
end $$;
grant usage on schema test to authenticated,anon;
grant execute on all functions in schema test to authenticated,anon;
insert into auth.users values
 ('00000000-0000-0000-0000-000000000001','owner-a@example.com',now()),
 ('00000000-0000-0000-0000-000000000002','staff-a@example.com',now()),
 ('00000000-0000-0000-0000-000000000003','owner-b@example.com',now()),
 ('00000000-0000-0000-0000-000000000004','staff-b@example.com',now()),
 ('00000000-0000-0000-0000-000000000005','admin-a@example.com',now()),
 ('00000000-0000-0000-0000-000000000006','invited@example.com',now());
insert into public.companies(id,name) values
 ('a0000000-0000-0000-0000-000000000001','Company A'),
 ('b0000000-0000-0000-0000-000000000001','Company B');
insert into public.members(company_id,user_id,role,full_name) values
 ('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','owner','Owner A'),
 ('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','staff','Staff A'),
 ('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','admin','Admin A'),
 ('b0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','owner','Owner B'),
 ('b0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','staff','Staff B');
-- A future January prevents test date changes from crossing the annual leave boundary.
select (date_trunc('year',now())+interval '1 year 10 days')::date as firstday \gset
select (date_trunc('year',now())+interval '1 year 12 days')::date as lastday \gset
set role anon;
select test.assert(public.shiftmv_ready(),'Anonymous startup check sees a protected workspace');
select test.denied('select * from public.companies','permission denied');
select test.denied($$select public.create_company('Forbidden','Anonymous','Other')$$,'permission denied');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select test.assert((select count(*)=1 from public.companies),'Staff sees one company');
select test.assert((select count(*)=1 from public.members),'Staff sees only their own membership');
select test.denied($$update public.members set role='owner'$$,'permission denied');
select test.denied($$select public.invite_member('a0000000-0000-0000-0000-000000000001','evil@example.com','Evil','Ops','admin')$$,'admin access required');
select test.denied($$select public.submit_leave('b0000000-0000-0000-0000-000000000001','annual',current_date+2,current_date+3,'Cross-company')$$,'membership required');
select public.submit_leave('a0000000-0000-0000-0000-000000000001','annual',:'firstday',:'lastday','Three days') as leaveid \gset
select test.denied(format('select public.submit_leave(%L,%L,%L,%L,%L)','a0000000-0000-0000-0000-000000000001','sick',:'firstday',:'lastday','Overlap'),'overlap');
select test.denied(format('select public.submit_leave(%L,%L,%L::date+20,%L::date+49,%L)','a0000000-0000-0000-0000-000000000001','annual',:'firstday',:'firstday','Too much'),'Not enough');
select test.denied(format('select public.review_leave(%L,%L,%L)',:'leaveid','approved','Self approval'),'admin access required');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
select test.assert((select count(*)=0 from public.leave_requests),'Other company cannot read leave');
select test.denied(format('select public.review_leave(%L,%L,%L)',:'leaveid','approved','Cross-company approval'),'admin access required');
select test.denied($$select public.update_member('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Hack','Ops','admin',true)$$,'admin access required');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select test.assert((select count(*)=3 from public.members),'Owner sees all own-company members');
select public.save_shift('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday'::date-1,'22:00','06:00','Night',0);
select test.denied(format('select public.save_shift(%L,%L,%L,%L,%L,%L,0)','a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday','05:00','13:00','Overlap'),'overlaps another shift');
select public.review_leave(:'leaveid','approved','Enjoy your leave');
select test.assert((select count(*)=0 from public.shifts),'Approval removes preceding overnight shift');
select test.denied(format('select public.save_shift(%L,%L,%L,%L,%L,%L,0)','a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday','06:00','14:00','Morning'),'approved leave');
select test.denied(format('select public.save_shift(%L,%L,%L::date-1,%L,%L,%L,0)','a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday','22:00','06:00','Night'),'approved leave');
select test.denied(format('select public.review_leave(%L,%L,%L)',:'leaveid','rejected','Stale decision'),'already been processed');
select public.save_shift('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday'::date+10,'06:00','14:00','Morning',0);
select test.denied(format('select public.save_shift(%L,%L,%L::date+10,%L,%L,%L,0)','a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',:'firstday','07:00','15:00','Stale edit'),'changed elsewhere');
select public.invite_member('a0000000-0000-0000-0000-000000000001','invited@example.com','New Staff','Kitchen','staff');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',false);
select test.assert(public.accept_invitations()=0,'Wrong email cannot claim invite');
select test.assert((select count(*)=1 from public.companies),'Wrong email remains in original company');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
select test.assert(public.accept_invitations()=1,'Verified invited user joins company');
select test.assert(public.member_role('a0000000-0000-0000-0000-000000000001')='staff','Invite does not elevate role');
select test.assert(public.accept_invitations()=0,'Invitation can be consumed only once');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000005',false);
select test.denied($$select public.update_member('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Staff','Ops','admin',true)$$,'Owner access required');
select test.denied($$select public.update_member('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Owner','Ops','staff',false)$$,'cannot be changed');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.update_member('a0000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000006','New Staff','Kitchen','staff',false);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
select test.assert((select count(*)=0 from public.companies),'Suspended user loses access');
select test.denied(format('select public.submit_leave(%L,%L,%L,%L,%L)','a0000000-0000-0000-0000-000000000001','annual',:'firstday',:'lastday','Suspended'),'membership required');
reset role;
select 'All company isolation and workflow checks passed' as result;

-- Applying stale/invalid drafts must never partially replace a week.
set role authenticated;
select date_trunc('week',now()+interval '3 years')::date as mon \gset
\set company 'a0000000-0000-0000-0000-000000000001'
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
select test.denied(format('select public.apply_roster(%L,%L,1,%L,%L,%L)',:'company',:'mon','{}','{}','[]'),'admin access required');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select jsonb_build_array(jsonb_build_object('company_id',:'company','user_id','00000000-0000-0000-0000-000000000002','day',:'mon','start_time','08:00','end_time','16:00','label','Day')) as draft \gset
select public.apply_roster(:'company',:'mon',1,'{}','{}',:'draft');
select test.assert((select count(*)=1 from public.shifts where day=:'mon'),'One shift saved');
select test.denied(format('select public.apply_roster(%L,%L,1,%L,%L,%L)',:'company',:'mon','{}','{}',:'draft'),'Roster changed');
select jsonb_object_agg(id::text,version) as snapshot,array_agg(id) as remove from public.shifts where day=:'mon' \gset
select test.denied(format('select public.apply_roster(%L,%L,1,%L,%L,%L)',:'company',:'mon',:'snapshot',:'remove',:'draft'::jsonb||:'draft'::jsonb),'changed elsewhere');
select test.assert((select id=any(:'remove'::uuid[]) from public.shifts where day=:'mon'),'Failed rebuild preserves original shift');
select public.apply_roster(:'company',:'mon',1,:'snapshot',:'remove',jsonb_set(:'draft','{0,start_time}','"09:00"'));
select test.assert((select start_time='09:00' from public.shifts where day=:'mon'),'Rebuild saved');
reset role;

-- The existing company settings API stores the optional headcount per company.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
select public.update_company(id,name,industry,settings || '{"staffCount":12}'::jsonb,version)
 from public.companies where id=:'company';
select test.assert((select settings->'staffCount'='12'::jsonb from public.companies where id=:'company'),'Owner saves a staff target');
reset role;
select test.assert((select not settings ? 'staffCount' from public.companies where id='b0000000-0000-0000-0000-000000000001'),'Staff target is isolated');
