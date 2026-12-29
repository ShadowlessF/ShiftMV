-- ShiftMV: company isolation and server-authorized mutations.
-- Run once in a new Supabase project's SQL Editor.
begin;
create table public.companies (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(name) between 2 and 100),
 industry text not null default 'Other',
 settings jsonb not null default '{"weeklyHours":48,"annualDays":30,"sickDays":30,"noticeDays":0,"departments":["Operations"],"shiftPatterns":[{"name":"Morning","start":"06:00","end":"14:00"},{"name":"Evening","start":"14:00","end":"22:00"}],"requirements":""}'::jsonb,
 version integer not null default 1,
 created_at timestamptz not null default now()
);
create table public.members (
 company_id uuid not null references public.companies on delete cascade,
 user_id uuid not null references auth.users,
 role text not null check(role in ('owner','admin','staff')),
 full_name text not null check(char_length(full_name) between 1 and 100),
 department text not null default 'Operations' check(char_length(department)<=100),
 active boolean not null default true,
 primary key(company_id,user_id)
);
create table public.invitations (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies on delete cascade,
 email text not null check(email=lower(trim(email)) and char_length(email)<=254 and position('@' in email)>1),
 full_name text not null check(char_length(full_name) between 1 and 100),
 role text not null check(role in ('admin','staff')),
 department text not null default 'Operations' check(char_length(department)<=100),
 expires_at timestamptz not null default now()+interval '7 days',
 unique(company_id,email)
);
create table public.shifts (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 user_id uuid not null,
 day date not null,
 start_time time not null,
 end_time time not null,
 label text not null check(char_length(label) between 1 and 60),
 version integer not null default 1,
 foreign key(company_id,user_id) references public.members,
 unique(company_id,user_id,day),
 check(start_time<>end_time)
);
create table public.leave_requests (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 user_id uuid not null,
 kind text not null check(kind in ('annual','sick','unpaid','other')),
 starts_on date not null,
 ends_on date not null,
 reason text not null default '' check(char_length(reason)<=1000),
 status text not null default 'pending' check(status in ('pending','approved','rejected','cancelled')),
 decision_note text not null default '' check(char_length(decision_note)<=1000),
 reviewed_by uuid references auth.users,
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 foreign key(company_id,user_id) references public.members,
 check(ends_on>=starts_on and ends_on-starts_on<366),
 check(extract(year from starts_on)=extract(year from ends_on))
);
create table public.activity (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies,
 actor_id uuid not null references auth.users,
 description text not null,
 created_at timestamptz not null default now()
);
create index shifts_company_day on public.shifts(company_id,day);
create index leave_company_dates on public.leave_requests(company_id,starts_on,ends_on);
create index members_user on public.members(user_id);
create index activity_company_date on public.activity(company_id,created_at desc);
create index invitations_email on public.invitations(email);
create function public.member_role(cid uuid) returns text language sql stable security definer set search_path='' as $$
 select role from public.members where company_id=cid and user_id=auth.uid() and active
$$;
create function public.is_manager(cid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(public.member_role(cid) in ('owner','admin'),false)
$$;
alter table public.companies enable row level security;
alter table public.members enable row level security;
alter table public.invitations enable row level security;
alter table public.shifts enable row level security;
alter table public.leave_requests enable row level security;
alter table public.activity enable row level security;
create policy companies_read on public.companies for select to authenticated using(public.member_role(id) is not null);
create policy members_read on public.members for select to authenticated using(public.is_manager(company_id) or (user_id=auth.uid() and public.member_role(company_id) is not null));
create policy invitations_read on public.invitations for select to authenticated using(public.is_manager(company_id));
create policy shifts_read on public.shifts for select to authenticated using(public.is_manager(company_id) or (user_id=auth.uid() and public.member_role(company_id) is not null));
create policy leaves_read on public.leave_requests for select to authenticated using(public.is_manager(company_id) or (user_id=auth.uid() and public.member_role(company_id) is not null));
create policy activity_read on public.activity for select to authenticated using(public.is_manager(company_id));
revoke all on public.companies,public.members,public.invitations,public.shifts,public.leave_requests,public.activity from anon,authenticated;
grant select on public.companies,public.members,public.invitations,public.shifts,public.leave_requests,public.activity to authenticated;
-- All writes go through scoped functions. Role choices in the browser confer no access.
create function public.create_company(company_name text,person_name text,company_industry text default 'Other') returns uuid
language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null) then raise exception 'Confirm your email first'; end if;
 insert into public.companies(name,industry) values(trim(company_name),left(company_industry,80)) returning id into cid;
 insert into public.members(company_id,user_id,role,full_name) values(cid,auth.uid(),'owner',trim(person_name));
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Company workspace created');
 return cid;
end $$;
create function public.accept_invitations() returns integer language plpgsql security definer set search_path='' as $$
declare mail text; n integer:=0; inv record;
begin
 select lower(email) into mail from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if mail is null then raise exception 'Confirm your email before joining a company'; end if;
 for inv in select * from public.invitations where email=mail and expires_at>now() for update loop
  -- Never re-enable a suspended member or change an existing role through an invitation.
  insert into public.members(company_id,user_id,role,full_name,department)
   values(inv.company_id,auth.uid(),inv.role,inv.full_name,inv.department) on conflict do nothing;
  delete from public.invitations where id=inv.id;
  n:=n+1;
 end loop;
 return n;
end $$;
create function public.invite_member(cid uuid,mail text,person_name text,member_department text,member_role text default 'staff') returns void
language plpgsql security definer set search_path='' as $$
begin
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 if member_role not in ('staff','admin') or (member_role='admin' and public.member_role(cid)<>'owner') then raise exception 'Only owners can invite admins'; end if;
 insert into public.invitations(company_id,email,full_name,department,role)
 values(cid,lower(trim(mail)),trim(person_name),trim(member_department),member_role)
 on conflict(company_id,email) do update set full_name=excluded.full_name,department=excluded.department,role=excluded.role,expires_at=now()+interval '7 days';
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Staff invitation prepared');
end $$;
create function public.revoke_invitation(invitation_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare inv public.invitations;
begin
 select * into inv from public.invitations where id=invitation_id for update;
 if not found or not public.is_manager(inv.company_id) then raise exception 'Invitation not available'; end if;
 if inv.role='admin' and public.member_role(inv.company_id)<>'owner' then raise exception 'Owner access required'; end if;
 delete from public.invitations where id=invitation_id;
end $$;
create function public.update_member(cid uuid,uid uuid,person_name text,member_department text,new_role text,enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare m public.members;
begin
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 select * into m from public.members where company_id=cid and user_id=uid for update;
 if not found then raise exception 'Member not found'; end if;
 if m.role='owner' or uid=auth.uid() then raise exception 'Owner and your own access cannot be changed here'; end if;
 if new_role not in ('staff','admin') then raise exception 'Invalid role'; end if;
 if public.member_role(cid)<>'owner' and (m.role<>'staff' or new_role<>'staff') then raise exception 'Owner access required for admin changes'; end if;
 update public.members set full_name=trim(person_name),department=trim(member_department),role=new_role,active=enabled where company_id=cid and user_id=uid;
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Team member updated');
end $$;
create function public.update_company(cid uuid,company_name text,company_industry text,config jsonb,expected_version integer) returns void
language plpgsql security definer set search_path='' as $$
declare p jsonb; d jsonb;
begin
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 if jsonb_typeof(config)<>'object' or not (config ?& array['weeklyHours','annualDays','sickDays','noticeDays','departments','shiftPatterns','requirements']) then raise exception 'Complete company settings required'; end if;
 if exists(select 1 from unnest(array['weeklyHours','annualDays','sickDays','noticeDays']) as k where jsonb_typeof(config->k) is distinct from 'number') or jsonb_typeof(config->'requirements') is distinct from 'string' then raise exception 'Invalid policy data types'; end if;
 if (config->>'weeklyHours')::numeric not between 1 and 84 or
    (config->>'annualDays')::integer not between 0 and 365 or
    (config->>'sickDays')::integer not between 0 and 365 or
    (config->>'noticeDays')::integer not between 0 and 365 then raise exception 'Invalid policy values'; end if;
 if jsonb_typeof(config->'departments')<>'array' or jsonb_array_length(config->'departments') not between 1 and 30 then raise exception 'Add 1–30 departments'; end if;
 for d in select value from jsonb_array_elements(config->'departments') loop
  if jsonb_typeof(d)<>'string' or char_length(d#>>'{}') not between 1 and 100 then raise exception 'Invalid department'; end if;
 end loop;
 if jsonb_typeof(config->'shiftPatterns')<>'array' or jsonb_array_length(config->'shiftPatterns') not between 1 and 10 then raise exception 'Add 1–10 shift patterns'; end if;
 for p in select value from jsonb_array_elements(config->'shiftPatterns') loop
  if jsonb_typeof(p->'name') is distinct from 'string' or jsonb_typeof(p->'start') is distinct from 'string' or jsonb_typeof(p->'end') is distinct from 'string' or not (p ?& array['name','start','end']) or char_length(p->>'name') not between 1 and 60 or (p->>'start') !~ '^[0-2][0-9]:[0-5][0-9]$' or (p->>'end') !~ '^[0-2][0-9]:[0-5][0-9]$' or (p->>'start')::time=(p->>'end')::time then raise exception 'Invalid shift pattern'; end if;
 end loop;
 if char_length(config->>'requirements')>3000 then raise exception 'Requirements must be under 3000 characters'; end if;
 update public.companies set name=trim(company_name),industry=left(company_industry,80),settings=config,version=version+1 where id=cid and version=expected_version;
 if not found then raise exception 'Settings changed elsewhere. Refresh and try again'; end if;
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Company settings updated');
end $$;
create function public.submit_leave(cid uuid,leave_kind text,first_day date,last_day date,leave_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare lid uuid; cfg jsonb; used integer; allowance integer;
begin
 if public.member_role(cid) is null then raise exception 'Company membership required'; end if;
 -- Serializes submissions, approval and scheduling for this member.
 perform 1 from public.members where company_id=cid and user_id=auth.uid() for update;
 if first_day is null or last_day is null or first_day<((now() at time zone 'Indian/Maldives')::date) or last_day<first_day or last_day-first_day>=366 or extract(year from first_day)<>extract(year from last_day) then raise exception 'Choose valid dates in one calendar year, starting today or later'; end if;
 select settings into cfg from public.companies where id=cid;
 if leave_kind='annual' and first_day<((now() at time zone 'Indian/Maldives')::date)+(cfg->>'noticeDays')::integer then raise exception 'This request does not meet the company notice period'; end if;
 if exists(select 1 from public.leave_requests where company_id=cid and user_id=auth.uid() and status in ('pending','approved') and starts_on<=last_day and ends_on>=first_day) then raise exception 'These dates overlap an existing request'; end if;
 if leave_kind in ('annual','sick') then
  allowance:=(cfg->>case when leave_kind='annual' then 'annualDays' else 'sickDays' end)::integer;
  select coalesce(sum(ends_on-starts_on+1),0) into used from public.leave_requests where company_id=cid and user_id=auth.uid() and kind=leave_kind and status in ('pending','approved') and extract(year from starts_on)=extract(year from first_day);
  if used+last_day-first_day+1>allowance then raise exception 'Not enough available leave days (pending requests reserve days)'; end if;
 end if;
 insert into public.leave_requests(company_id,user_id,kind,starts_on,ends_on,reason) values(cid,auth.uid(),leave_kind,first_day,last_day,trim(leave_reason)) returning id into lid;
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Leave request submitted');
 return lid;
end $$;
create function public.review_leave(request_id uuid,decision text,note text default '') returns void
language plpgsql security definer set search_path='' as $$
declare r public.leave_requests;
begin
 select * into r from public.leave_requests where id=request_id;
 if not found or not public.is_manager(r.company_id) then raise exception 'Company admin access required'; end if;
 if r.user_id=auth.uid() then raise exception 'Another company admin must review your leave'; end if;
 if decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
 perform 1 from public.members where company_id=r.company_id and user_id=r.user_id for update;
 select * into r from public.leave_requests where id=request_id for update;
 if r.status<>'pending' then raise exception 'This request has already been processed'; end if;
 update public.leave_requests set status=decision,decision_note=trim(note),reviewed_by=auth.uid(),reviewed_at=now() where id=request_id;
 if decision='approved' then
  -- Also removes previous-day overnight shifts that run into the first leave day.
  delete from public.shifts where company_id=r.company_id and user_id=r.user_id
   and tsrange(day+start_time,day+end_time+case when end_time<start_time then interval '1 day' else interval '0 day' end,'[)')
    && tsrange(r.starts_on::timestamp,(r.ends_on+1)::timestamp,'[)');
 end if;
 insert into public.activity(company_id,actor_id,description) values(r.company_id,auth.uid(),'Leave request '||decision);
end $$;
create function public.cancel_leave(request_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.leave_requests;
begin
 select * into r from public.leave_requests where id=request_id;
 if not found or r.user_id<>auth.uid() or public.member_role(r.company_id) is null then raise exception 'Request not available'; end if;
 perform 1 from public.members where company_id=r.company_id and user_id=r.user_id for update;
 update public.leave_requests set status='cancelled' where id=request_id and status='pending';
 if not found then raise exception 'Only pending requests can be cancelled'; end if;
end $$;
create function public.save_shift(cid uuid,uid uuid,shift_day date,begins time,ends time,shift_label text,expected_version integer default 0) returns void
language plpgsql security definer set search_path='' as $$
declare existing public.shifts; span tsrange;
begin
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 perform 1 from public.members where company_id=cid and user_id=uid and active for update;
 if not found then raise exception 'Active company member required'; end if;
 if begins=ends then raise exception 'Start and end must differ'; end if;
 span:=tsrange(shift_day+begins,shift_day+ends+case when ends<begins then interval '1 day' else interval '0 day' end,'[)');
 if exists(select 1 from public.leave_requests where company_id=cid and user_id=uid and status='approved' and span && tsrange(starts_on::timestamp,(ends_on+1)::timestamp,'[)')) then raise exception 'Employee has approved leave'; end if;
 if exists(select 1 from public.shifts where company_id=cid and user_id=uid and day<>shift_day and span && tsrange(day+start_time,day+end_time+case when end_time<start_time then interval '1 day' else interval '0 day' end,'[)')) then raise exception 'This overlaps another shift'; end if;
 select * into existing from public.shifts where company_id=cid and user_id=uid and day=shift_day;
 if found then
  if existing.version<>expected_version then raise exception 'Shift changed elsewhere. Refresh and try again'; end if;
  update public.shifts set start_time=begins,end_time=ends,label=trim(shift_label),version=version+1 where id=existing.id;
 else
  if expected_version<>0 then raise exception 'Shift changed elsewhere. Refresh and try again'; end if;
  insert into public.shifts(company_id,user_id,day,start_time,end_time,label) values(cid,uid,shift_day,begins,ends,trim(shift_label));
 end if;
 insert into public.activity(company_id,actor_id,description) values(cid,auth.uid(),'Roster assignment saved');
end $$;
create function public.delete_shift(shift_id uuid,expected_version integer) returns void language plpgsql security definer set search_path='' as $$
declare s public.shifts;
begin
 select * into s from public.shifts where id=shift_id;
 if not found or not public.is_manager(s.company_id) then raise exception 'Shift not available'; end if;
 perform 1 from public.members where company_id=s.company_id and user_id=s.user_id for update;
 delete from public.shifts where id=shift_id and version=expected_version;
 if not found then raise exception 'Shift changed elsewhere. Refresh and try again'; end if;
end $$;
-- Supabase grants PUBLIC execute on functions by default; remove that exposure.
revoke all on function public.member_role(uuid),public.is_manager(uuid),public.create_company(text,text,text),public.accept_invitations(),public.invite_member(uuid,text,text,text,text),public.revoke_invitation(uuid),public.update_member(uuid,uuid,text,text,text,boolean),public.update_company(uuid,text,text,jsonb,integer),public.submit_leave(uuid,text,date,date,text),public.review_leave(uuid,text,text),public.cancel_leave(uuid),public.save_shift(uuid,uuid,date,time,time,text,integer),public.delete_shift(uuid,integer) from public,anon;
grant execute on function public.member_role(uuid),public.is_manager(uuid),public.create_company(text,text,text),public.accept_invitations(),public.invite_member(uuid,text,text,text,text),public.revoke_invitation(uuid),public.update_member(uuid,uuid,text,text,text,boolean),public.update_company(uuid,text,text,jsonb,integer),public.submit_leave(uuid,text,date,date,text),public.review_leave(uuid,text,text),public.cancel_leave(uuid),public.save_shift(uuid,uuid,date,time,time,text,integer),public.delete_shift(uuid,integer) to authenticated;
commit;
