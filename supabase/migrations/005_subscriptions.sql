-- ShiftMV platform subscription reporting. Apply once in the project SQL editor.
-- No company role confers this permission. Only the database operator can grant it.
begin;
create table public.shiftmv_subscription_reader (
 singleton boolean primary key default true check (singleton),
 user_id uuid not null unique references auth.users(id) on delete cascade
);
create table public.shiftmv_subscriptions (
 company_id uuid primary key references public.companies(id) on delete cascade,
 plan text not null check (char_length(trim(plan)) between 1 and 100),
 status text not null check(status in ('trial','active','past_due','cancelled','expired')),
 expires_on date check (expires_on is null or expires_on between date '1900-01-01' and date '9999-12-31')
);
alter table public.shiftmv_subscription_reader enable row level security;
alter table public.shiftmv_subscriptions enable row level security;
revoke all on public.shiftmv_subscription_reader,public.shiftmv_subscriptions from public,anon,authenticated;

create function public.can_view_subscriptions() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.shiftmv_subscription_reader r join auth.users u on u.id=r.user_id
  where r.user_id=auth.uid() and u.email_confirmed_at is not null
 );
$$;
create function public.list_shiftmv_subscriptions(after_id uuid default null)
returns table(company_id uuid,company_name text,plan text,status text,expires_on date)
language plpgsql stable security definer set search_path='' as $$
begin
 if public.can_view_subscriptions() is not true then
  raise exception 'Subscription read access required' using errcode='42501';
 end if;
 return query
  select c.id,c.name,s.plan,
   case when s.company_id is null then 'unrecorded'
        when s.status in ('active','trial') and s.expires_on < (now() at time zone 'Indian/Maldives')::date then 'expired'
        else s.status end,s.expires_on
  from public.companies c left join public.shiftmv_subscriptions s on s.company_id=c.id
  where after_id is null or c.id>after_id
  order by c.id limit 250;
end $$;
revoke all on function public.can_view_subscriptions(),public.list_shiftmv_subscriptions(uuid) from public,anon,authenticated;
grant execute on function public.can_view_subscriptions(),public.list_shiftmv_subscriptions(uuid) to authenticated;
-- ACCOUNT_BINDING
notify pgrst,'reload schema';
commit;
