-- ShiftMV activity logging. Run once as project operator. Independent of subscriptions.
begin;
create table public.shiftmv_activity_reader (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null unique references auth.users(id) on delete cascade
);
create table public.shiftmv_visits (
 company_id uuid not null references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null,
 visit_id uuid not null default gen_random_uuid(),
 entered_at timestamptz not null default clock_timestamp(),
 last_seen timestamptz not null default clock_timestamp(),
 signout_at timestamptz,
 device text not null,
 primary key(company_id,user_id,session_id)
);
create index shiftmv_visits_activity on public.shiftmv_visits(company_id,user_id,entered_at desc);
create table public.shiftmv_auth_failures (
 id uuid primary key default gen_random_uuid(),
 company_id uuid references public.companies(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 happened_at timestamptz not null default clock_timestamp()
);
create index shiftmv_auth_failures_date on public.shiftmv_auth_failures(company_id,happened_at desc);
alter table public.shiftmv_activity_reader enable row level security;
alter table public.shiftmv_visits enable row level security;
alter table public.shiftmv_auth_failures enable row level security;
revoke all on public.shiftmv_activity_reader,public.shiftmv_visits,public.shiftmv_auth_failures from public,anon,authenticated;

create function public.shiftmv_activity_access() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.shiftmv_activity_reader r join auth.users u on r.user_id=u.id
   where r.user_id=auth.uid() and u.email_confirmed_at is not null);
$$;

-- One visit per verified session and selected workspace. Never trust client-supplied identities or times.
create function public.shiftmv_touch(workspace uuid, signing_out boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 sid uuid:=(auth.jwt()->>'session_id')::uuid;
 agent text;
 device_label text;
begin
 select lower(coalesce(s.user_agent,'')) into agent from auth.sessions s
 where s.id=sid and s.user_id=actor;
 if not found then raise exception 'Active session required'; end if;
 if signing_out then
  update public.shiftmv_visits set signout_at=clock_timestamp()
   where user_id=actor and session_id=sid;
  return;
 end if;
 if public.member_role(workspace) is null then raise exception 'Active membership required'; end if;
 device_label:=(case when agent like '%ipad%' or agent like '%tablet%' then 'Tablet'
  when agent similar to '%(iphone|android|mobile)%' then 'Mobile'
  when agent similar to '%(windows|macintosh|linux|cros)%' then 'Computer' else 'Unknown device' end)
  ||' · '||(case when agent similar to '%(edg/|edga/|edgios/)%' then 'Edge'
   when agent similar to '%(firefox/|fxios/)%' then 'Firefox'
   when agent like '%opr/%' then 'Opera'
   when agent similar to '%(chrome/|crios/)%' then 'Chrome'
   when agent like '%safari/%' then 'Safari' else 'Unknown browser' end);
 insert into public.shiftmv_visits(company_id,user_id,session_id,device)
 values(workspace,actor,sid,device_label)
 on conflict(company_id,user_id,session_id) do update
 set last_seen=clock_timestamp(),signout_at=null
 where public.shiftmv_visits.last_seen < now()-interval '15 seconds'
 and (public.shiftmv_visits.signout_at is null or public.shiftmv_visits.signout_at < now()-interval '30 seconds');
end $$;

-- Optional Supabase Auth password verification hook. Preserve the provider's authentication decision.
-- A failed attempt cannot identify a selected company. Ambiguous accounts are platform-only.
create function public.shiftmv_password_attempt(event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if event->'valid'='false'::jsonb then
  insert into public.shiftmv_auth_failures(user_id,company_id)
   select (event->>'user_id')::uuid,
    case when count(*)=1 then min(m.company_id::text)::uuid end
   from public.members m where m.user_id=(event->>'user_id')::uuid and m.active
   having count(*)>0;
 end if;
 return '{"decision":"continue"}'::jsonb;
exception when others then
 return '{"decision":"continue"}'::jsonb;
end $$;
revoke all on function public.shiftmv_password_attempt(jsonb) from public,anon,authenticated;
grant execute on function public.shiftmv_password_attempt(jsonb) to supabase_auth_admin;

-- Existing activity records cover settings, invitations, member edits, scheduling and approvals.
-- Also retain actions that would otherwise disappear with a deleted record.
create function public.shiftmv_deleted_item() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is not null then
  if tg_table_name='shifts' then
   insert into public.activity(company_id,actor_id,description)
   values(old.company_id,auth.uid(),'Shift removed · '||old.day::text||' · '||to_char(old.start_time,'HH24:MI')||'–'||to_char(old.end_time,'HH24:MI'));
  elsif public.is_manager(old.company_id) then
   insert into public.activity(company_id,actor_id,description)
   values(old.company_id,auth.uid(),'Invitation removed');
  end if;
 end if;
 return old;
end $$;
revoke all on function public.shiftmv_deleted_item() from public,anon,authenticated;
create trigger shiftmv_removed_shift after delete on public.shifts for each row execute function public.shiftmv_deleted_item();
create trigger shiftmv_removed_invitation after delete on public.invitations for each row execute function public.shiftmv_deleted_item();

create function public.shiftmv_activity_report(workspace uuid, category text default 'all', until_at timestamptz default null, until_key text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 full_access boolean:=public.shiftmv_activity_access();
 result jsonb;
begin
 if not full_access and (workspace is null or not public.is_manager(workspace)) then
  raise exception 'Activity access required' using errcode='42501';
 end if;
 if not exists(select 1 from auth.sessions s where s.id=(auth.jwt()->>'session_id')::uuid and s.user_id=auth.uid())
  then raise exception 'Active session required'; end if;
 with scope as (
  select c.id,c.name from public.companies c where workspace is null or c.id=workspace
 ), visits as (
  select v.*,s.id is not null as live
  from public.shiftmv_visits v join scope c on c.id=v.company_id
  left join auth.sessions s on s.id=v.session_id and s.user_id=v.user_id
 ), members as (
  select m.company_id,m.user_id,m.full_name,m.role,c.name as company,
    max(v.entered_at) as last_login,max(v.last_seen) as last_seen,
    coalesce(bool_or(v.live and v.last_seen>=now()-interval '90 seconds'),false) as online,
    (array_agg(v.device order by v.last_seen desc))[1] as device
  from public.members m join scope c on c.id=m.company_id
  left join visits v using(company_id,user_id)
  where m.active group by m.company_id,m.user_id,m.full_name,m.role,c.name
 ), events as (
  select a.id::text as key,a.created_at as at,a.company_id,a.actor_id as actor,
    'changes' as kind,a.description as detail from public.activity a join scope c on c.id=a.company_id
  union all select 'in'||v.visit_id,v.entered_at,v.company_id,v.user_id,'login',v.device from visits v
  union all select 'out'||v.visit_id,v.signout_at,v.company_id,v.user_id,'logout',v.device
   from visits v where v.signout_at is not null and not v.live
  union all select 'fail'||f.id,f.happened_at,f.company_id,f.user_id,'failed','Incorrect password'
   from public.shiftmv_auth_failures f where workspace is null or f.company_id=workspace
  union all select p.kind||s.id,(to_jsonb(s)->>p.field)::timestamptz,s.company_id,s.user_id,p.kind,s.label
   from public.shifts s join scope c on c.id=s.company_id
   cross join (values ('checkin','checked_in_at'),('checkout','checked_out_at')) p(kind,field)
   where to_jsonb(s)->>p.field is not null
 ), page as (
  select x.at,x.key,x.kind,x.detail,c.name as company,
   coalesce(m.full_name,case when x.company_id is null then 'Multi-company account' else 'Former member' end) as person,
   m.role
  from events x left join scope c on c.id=x.company_id
   left join public.members m on m.company_id=x.company_id and m.user_id=x.actor
  where (category='all' or x.kind=category or (category='attendance' and x.kind in ('checkin','checkout')))
   and (until_at is null or (x.at,x.key)<(until_at,until_key))
  order by x.at desc,x.key desc limit 101
 )
 select jsonb_build_object(
  'companies',coalesce((select jsonb_agg(c order by name,id) from scope c),'[]'),
  'team',coalesce((select jsonb_agg(to_jsonb(m)-'user_id' order by online desc,full_name) from members m),'[]'),
  'events',coalesce((select jsonb_agg(p order by at desc,key desc) from page p),'[]')
 ) into result;
 return result;
end $$;
revoke all on function public.shiftmv_activity_access(),public.shiftmv_touch(uuid,boolean),public.shiftmv_activity_report(uuid,text,timestamptz,text) from public,anon;
grant execute on function public.shiftmv_activity_access(),public.shiftmv_touch(uuid,boolean),public.shiftmv_activity_report(uuid,text,timestamptz,text) to authenticated;
-- ACCOUNT_BINDING
notify pgrst,'reload schema';
commit;
