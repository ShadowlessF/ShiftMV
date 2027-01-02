-- ShiftMV staff operations. Run once after 004_attendance.sql.
begin;
alter table public.shifts add column site_verified boolean, add column attendance_grace integer;

-- Keep previously installed shift checks and server time, but make the new gate mandatory.
alter function public.record_attendance(uuid,text,integer) rename to shiftmv_punch_internal;
revoke all on function public.shiftmv_punch_internal(uuid,text,integer) from public,anon,authenticated;
create function public.record_attendance(shift_id uuid,action text,expected_version integer,
 latitude double precision default null,longitude double precision default null,accuracy double precision default null)
returns void language plpgsql security definer set search_path='' as $$
declare
 rules jsonb;
 lat double precision;
 lon double precision;
 radius double precision;
 dist double precision;
 verify boolean;
begin
 if action='in' then
  select c.settings->'attendance' into rules from public.companies c join public.shifts s on s.company_id=c.id
    where s.id=shift_id and s.user_id=auth.uid() for share of c;
  if not found then raise exception 'Shift unavailable'; end if;
  verify:=coalesce((rules->>'geo')::boolean,false);
  if verify then
   lat:=(rules->>'lat')::double precision;
   lon:=(rules->>'lon')::double precision;
   radius:=(rules->>'radius')::double precision;
   if lat is null or lon is null or radius is null or not (lat between -90 and 90 and lon between -180 and 180 and radius between 25 and 5000)
    then raise exception 'Ask your manager to check workplace settings'; end if;
   if latitude is null or longitude is null or accuracy is null or not (latitude between -90 and 90 and longitude between -180 and 180 and accuracy between 0 and radius)
    then raise exception 'A precise location is required at check-in. Enable precise location and retry'; end if;
   dist:=12742000*asin(sqrt(least(1.0,power(sin(radians(latitude-lat)/2),2)+
      cos(radians(lat))*cos(radians(latitude))*power(sin(radians(longitude-lon)/2),2))));
   if dist>radius then raise exception 'Outside the workplace radius. Move closer and retry'; end if;
  end if;
 end if;
 perform public.shiftmv_punch_internal(shift_id,action,expected_version);
 if action='in' then
  update public.shifts set site_verified=verify,attendance_grace=coalesce((rules->>'grace')::integer,5) where id=shift_id;
 end if;
end $$;
revoke all on function public.record_attendance(uuid,text,integer,double precision,double precision,double precision) from public,anon;
grant execute on function public.record_attendance(uuid,text,integer,double precision,double precision,double precision) to authenticated;

create table public.shiftmv_alerts (
 id uuid primary key default gen_random_uuid(),company_id uuid not null,user_id uuid not null,
 message text not null,created_at timestamptz not null default clock_timestamp(),seen boolean not null default false,
 foreign key(company_id,user_id) references public.members
);
create index shiftmv_alert_recipient on public.shiftmv_alerts(user_id,company_id,created_at desc);
create table public.shiftmv_swaps (
 id uuid primary key default gen_random_uuid(),company_id uuid not null,
 requester uuid not null,peer uuid not null,offered uuid not null,returned uuid,
 offer_version integer not null,return_version integer,offer_text text not null,return_text text,
 status text not null default 'requested' check(status in ('requested','confirm','pending','approved','declined','cancelled','expired')),
 created_at timestamptz not null default clock_timestamp(),decided_by uuid,
 foreign key(company_id,requester) references public.members,foreign key(company_id,peer) references public.members,
 check(requester<>peer)
);
create index shiftmv_swaps_company on public.shiftmv_swaps(company_id,created_at desc);
alter table public.shiftmv_swaps enable row level security;
alter table public.shiftmv_alerts enable row level security;
revoke all on public.shiftmv_alerts,public.shiftmv_swaps from public,anon,authenticated;

create function public.shiftmv_notify(cid uuid,recipient uuid,body text) returns void
language sql security definer set search_path='' as $$
 insert into public.shiftmv_alerts(company_id,user_id,message)
 select cid,user_id,body from public.members where company_id=cid and active
 and case when recipient is null then role in ('owner','admin') else user_id=recipient end
$$;
revoke all on function public.shiftmv_notify(uuid,uuid,text) from public,anon,authenticated;

create function public.shiftmv_changes() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.shifts; r public.shiftmv_swaps; msg text;
begin
 if tg_table_name='leave_requests' then
  if new.status='pending' or new.status='cancelled' then
   perform public.shiftmv_notify(new.company_id,null,'Leave '||new.status||' · '||
    (select full_name from public.members where company_id=new.company_id and user_id=new.user_id)||' · '||new.starts_on);
  else
   perform public.shiftmv_notify(new.company_id,new.user_id,'Leave '||new.status||' · '||new.starts_on||' to '||new.ends_on);
  end if;
  return new;
 end if;
 if tg_op='DELETE' then s:=old; else s:=new; end if;
 msg:=case tg_op when 'INSERT' then 'New shift' when 'DELETE' then 'Shift removed' else 'Shift changed' end;
 perform public.shiftmv_notify(s.company_id,s.user_id,msg||' · '||s.day||' · '||to_char(s.start_time,'HH24:MI')||'–'||to_char(s.end_time,'HH24:MI'));
 if tg_op<>'INSERT' then
  for r in update public.shiftmv_swaps set status='expired' where company_id=s.company_id
   and status in ('requested','confirm','pending') and (offered=s.id or returned=s.id) returning *
  loop
   perform public.shiftmv_notify(r.company_id,r.requester,'Swap expired after a roster change · '||r.offer_text);
   perform public.shiftmv_notify(r.company_id,r.peer,'Swap expired after a roster change · '||r.offer_text);
  end loop;
 end if;
 return s;
end $$;
revoke all on function public.shiftmv_changes() from public,anon,authenticated;
create trigger shiftmv_leave_notice after insert or update of status on public.leave_requests for each row execute function public.shiftmv_changes();
create trigger shiftmv_shift_notice after insert or delete or update of start_time,end_time,label on public.shifts for each row execute function public.shiftmv_changes();

create function public.shiftmv_inbox() returns jsonb language sql stable security definer set search_path='' as $$
 with mine as (select company_id,role from public.members where user_id=auth.uid() and active)
 select jsonb_build_object(
 'peers',coalesce((select jsonb_agg(jsonb_build_object('user_id',m.user_id,'company_id',m.company_id,'full_name',m.full_name) order by m.full_name)
  from public.members m join mine using(company_id) where m.active and m.role='staff'),'[]'),
 'alerts',coalesce((select jsonb_agg(a order by a.created_at desc) from mine m
  cross join lateral (select n.* from public.shiftmv_alerts n where n.company_id=m.company_id and n.user_id=auth.uid()
   order by n.created_at desc limit 100) a),'[]'),
 'swaps',coalesce((select jsonb_agg(s order by s.created_at desc) from public.shiftmv_swaps s join mine m using(company_id)
  where m.role in ('owner','admin') or auth.uid() in (s.requester,s.peer)),'[]'))
$$;
create function public.shiftmv_read_alerts(cid uuid,ids uuid[]) returns void
language sql security definer set search_path='' as $$
 update public.shiftmv_alerts set seen=true where company_id=cid and user_id=auth.uid() and id=any(ids)
 and public.member_role(cid) is not null
$$;

-- Each participant chooses only their own shift. Both agree before a manager decides.
create function public.shiftmv_swap(cid uuid,step text,swap_id uuid default null,shift_id uuid default null,partner uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); r public.shiftmv_swaps; a public.shifts; b public.shifts;
 stamp timestamp; state text; msg text;
begin
 if public.member_role(cid) is null then raise exception 'Active membership required'; end if;
 if step='request' then
  if partner is null or partner=actor then raise exception 'Choose another staff member'; end if;
  r.requester:=actor; r.peer:=partner; r.offered:=shift_id;
 else
  select * into r from public.shiftmv_swaps where id=swap_id and company_id=cid;
  if not found or (actor not in (r.requester,r.peer) and not public.is_manager(cid)) then raise exception 'Swap unavailable'; end if;
 end if;
 perform 1 from public.members where company_id=cid and user_id in (actor,r.requester,r.peer) order by user_id for update;
 if public.member_role(cid) is null then raise exception 'Active membership required'; end if;
 if step is distinct from 'request' then
  select * into r from public.shiftmv_swaps where id=swap_id and company_id=cid for update;
  if not found or r.status not in ('requested','confirm','pending') then raise exception 'This swap is closed'; end if;
 end if;
 if step='cancel' and r.requester=actor then state:='cancelled';
 elsif step='decline' and (r.peer=actor or (r.status='pending' and public.is_manager(cid) and actor<>r.requester)) then state:='declined';
 else
  if (select count(*) from public.members where company_id=cid and active and role='staff' and user_id in (r.requester,r.peer))<>2
   then raise exception 'Two active staff members are required'; end if;
  stamp:=clock_timestamp() at time zone 'Indian/Maldives';
  select * into a from public.shifts where company_id=cid and user_id=r.requester and id=r.offered for update;
  if not found or a.checked_in_at is not null or a.day+a.start_time<=stamp or (step<>'request' and a.version<>r.offer_version)
   then raise exception 'Offered shift is unavailable'; end if;
  if step='request' then
   if exists(select 1 from public.shiftmv_swaps where company_id=cid and status in ('requested','confirm','pending') and (offered=a.id or returned=a.id))
    then raise exception 'Shift already in a swap'; end if;
   insert into public.shiftmv_swaps(company_id,requester,peer,offered,offer_version,offer_text)
    values(cid,actor,partner,a.id,a.version,a.day||' · '||to_char(a.start_time,'HH24:MI')||'–'||to_char(a.end_time,'HH24:MI')) returning * into r;
   state:='requested';
  else
   if step='offer' then r.returned:=shift_id; end if;
   select * into b from public.shifts where company_id=cid and user_id=r.peer and id=r.returned for update;
   if not found or b.checked_in_at is not null or b.day+b.start_time<=stamp or (step<>'offer' and b.version<>r.return_version)
    then raise exception 'Return shift is unavailable'; end if;
   if step='offer' and r.status='requested' and actor=r.peer then
    if exists(select 1 from public.shiftmv_swaps where company_id=cid and status in ('requested','confirm','pending') and (offered=b.id or returned=b.id))
     then raise exception 'Shift already in a swap'; end if;
    update public.shiftmv_swaps set returned=b.id,return_version=b.version,
     return_text=b.day||' · '||to_char(b.start_time,'HH24:MI')||'–'||to_char(b.end_time,'HH24:MI') where id=r.id;
    state:='confirm';
   elsif step='confirm' and r.status='confirm' and actor=r.requester then state:='pending';
   elsif step='approve' and r.status='pending' and public.is_manager(cid) and actor not in (r.peer,r.requester) then state:='approved';
   else raise exception 'Swap action not permitted'; end if;
  end if;
 end if;
 update public.shiftmv_swaps set status=state,decided_by=case when state in ('approved','declined') then actor end where id=r.id;
 if state='approved' then
  -- save_shift enforces approved leave, duplicate days and overnight overlap. Errors roll back both moves.
  delete from public.shifts where company_id=cid and id in (a.id,b.id);
  perform public.save_shift(cid,b.user_id,a.day,a.start_time,a.end_time,a.label,0);
  perform public.save_shift(cid,a.user_id,b.day,b.start_time,b.end_time,b.label,0);
 end if;
 msg:='Shift swap · '||case state when 'confirm' then 'Return shift offered' when 'pending' then 'Awaiting manager' else state end||' · '||r.offer_text;
 perform public.shiftmv_notify(cid,r.requester,msg);
 perform public.shiftmv_notify(cid,r.peer,msg);
 if state='pending' then perform public.shiftmv_notify(cid,null,msg); end if;
 insert into public.activity(company_id,actor_id,description) values(cid,actor,msg);
end $$;
revoke all on function public.shiftmv_swap(uuid,text,uuid,uuid,uuid),public.shiftmv_inbox(),public.shiftmv_read_alerts(uuid,uuid[]) from public,anon;
grant execute on function public.shiftmv_swap(uuid,text,uuid,uuid,uuid),public.shiftmv_inbox(),public.shiftmv_read_alerts(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
select 'ShiftMV staff tools installed' as result;
