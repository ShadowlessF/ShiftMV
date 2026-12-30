-- Public startup check. Reads database metadata only, with caller privileges.
begin;
create function public.shiftmv_ready() returns boolean
language sql stable security invoker set search_path='' as $$
 select count(*) = 6 and bool_and(c.relrowsecurity and not has_table_privilege('anon',c.oid,'SELECT'))
   and to_regprocedure('public.apply_roster(uuid,date,integer,jsonb,uuid[],jsonb)') is not null
 from pg_catalog.pg_class c
 where c.relnamespace='public'::regnamespace and c.relkind='r'
   and c.relname in ('companies','members','invitations','shifts','leave_requests','activity');
$$;
revoke all on function public.shiftmv_ready() from public;
grant execute on function public.shiftmv_ready() to anon,authenticated;
commit;