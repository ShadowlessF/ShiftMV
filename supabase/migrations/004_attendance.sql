-- ShiftMV attendance upgrade. Run once on an existing ShiftMV workspace.
-- Keeps existing shifts and their company access policies.
begin;
alter table public.shifts
 add column checked_in_at timestamptz,
 add column checked_out_at timestamptz,
 add constraint attendance_order check (checked_out_at is null or
   (checked_in_at is not null and checked_out_at >= checked_in_at));
create unique index shifts_one_open_per_member on public.shifts(company_id,user_id)
 where checked_in_at is not null and checked_out_at is null;

-- Keep recorded time intact through manual edits, roster rebuilds and leave approvals.
create function public.protect_attended_shift() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.checked_in_at is not null then
  raise exception 'A shift with recorded attendance cannot be changed or removed';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function public.protect_attended_shift() from public,anon,authenticated;
create trigger protect_attended_shift before delete or update of
 company_id,user_id,day,start_time,end_time,label on public.shifts
 for each row execute function public.protect_attended_shift();

create function public.record_attendance(shift_id uuid,action text,expected_version integer)
returns void language plpgsql security definer set search_path='' as $$
declare
 worker uuid:=auth.uid();
 workspace uuid;
 s public.shifts;
 stamped timestamptz;
 local_stamp timestamp;
begin
 select company_id into workspace from public.shifts where id=shift_id and user_id=worker;
 if not found then raise exception 'Shift unavailable'; end if;
 -- Use the same lock order as shift edits and approvals.
 perform 1 from public.members where company_id=workspace and user_id=worker and active for update;
 if not found then raise exception 'Active membership required'; end if;
 select * into s from public.shifts
  where id=shift_id and company_id=workspace and user_id=worker for update;
 if not found or s.version is distinct from expected_version then
  raise exception 'Shift changed. Refresh and try again';
 end if;
 stamped:=clock_timestamp();
 local_stamp:=stamped at time zone 'Indian/Maldives';
 if action='in' then
  if s.checked_in_at is not null then raise exception 'Already checked in'; end if;
  if local_stamp < s.day+s.start_time then raise exception 'Your shift has not started'; end if;
  if local_stamp >= s.day+s.end_time+(case when s.end_time<s.start_time then interval '1 day' else interval '0 days' end)
   then raise exception 'Your shift has ended'; end if;
  if exists(select 1 from public.shifts where company_id=workspace and user_id=worker
    and checked_in_at is not null and checked_out_at is null) then
   raise exception 'Check out of your previous shift first';
  end if;
  update public.shifts set checked_in_at=stamped,version=version+1 where id=s.id;
 elsif action='out' then
  if s.checked_in_at is null then raise exception 'Check in first'; end if;
  if s.checked_out_at is not null then raise exception 'Already checked out'; end if;
  update public.shifts set checked_out_at=stamped,version=version+1 where id=s.id;
 else raise exception 'Invalid attendance action';
 end if;
end $$;
revoke all on function public.record_attendance(uuid,text,integer) from public,anon;
grant execute on function public.record_attendance(uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
select 'ShiftMV attendance installed' as result;
