-- Apply a reviewed plan in one transaction. No direct table writes from clients.
begin;
create function public.apply_roster(cid uuid,week_start date,company_version integer,
 expected_shifts jsonb,remove_ids uuid[],proposed jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
 current_shifts jsonb;
 target record;
 earliest date:=greatest(week_start,(now() at time zone 'Indian/Maldives')::date);
 removed integer;
begin
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 if week_start is null or extract(isodow from week_start)<>1 or
    jsonb_typeof(proposed) is distinct from 'array' or remove_ids is null then
  raise exception 'Invalid roster draft';
 end if;
 perform 1 from public.companies where id=cid and version=company_version for update;
 if not found then raise exception 'Settings changed. Refresh and generate another roster'; end if;
 -- Manual edits and approvals use the same employee locks.
 perform 1 from public.members where company_id=cid order by user_id for update;
 if not public.is_manager(cid) then raise exception 'Company admin access required'; end if;
 select coalesce(jsonb_object_agg(id::text,version),'{}'::jsonb) into current_shifts
 from public.shifts where company_id=cid and day between week_start-2 and week_start+13;
 if current_shifts is distinct from expected_shifts then
  raise exception 'Roster changed. Refresh and generate another roster';
 end if;
 delete from public.shifts s where s.company_id=cid and s.id=any(remove_ids)
  and s.day between earliest and week_start+6
  and exists(select 1 from public.members m where m.user_id=s.user_id and m.company_id=cid and m.active);
 get diagnostics removed=row_count;
 if removed<>cardinality(remove_ids) then raise exception 'Invalid shift removal'; end if;
 for target in select * from jsonb_to_recordset(proposed)
  as a(company_id uuid,user_id uuid,day date,start_time time,end_time time,label text)
 loop
  if target.company_id is distinct from cid or target.day is null or target.day not between earliest and week_start+6
   then raise exception 'Assignment outside this company or week'; end if;
  perform public.save_shift(cid,target.user_id,target.day,target.start_time,target.end_time,target.label,0);
 end loop;
 insert into public.activity(company_id,actor_id,description)
 values(cid,auth.uid(),format('Auto-roster · %s shifts added, %s removed',jsonb_array_length(proposed),removed));
end $$;
revoke all on function public.apply_roster(uuid,date,integer,jsonb,uuid[],jsonb) from public,anon;
grant execute on function public.apply_roster(uuid,date,integer,jsonb,uuid[],jsonb) to authenticated;
commit;
