-- Background (system) AI spend is marked when it's recorded. Before this, "user_id is null" meant system, but a
-- deleted user's rows also end up with user_id null and were wrongly counted against the system daily budget.
alter table public.ai_usage add column is_system boolean not null default false;
update public.ai_usage set is_system = true where user_id is null and task in ('market_pulse', 'jd_extract');

create or replace function public.ai_spend_since(
  p_since timestamptz, p_user uuid default null, p_exclude_admins boolean default false, p_system_only boolean default false
)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0)
  from public.ai_usage u
  left join public.profiles p on p.id = u.user_id
  where u.created_at >= p_since
    and (p_user is null or u.user_id = p_user)
    and (not p_exclude_admins or (u.user_id is not null and p.role <> 'admin'))
    and (not p_system_only or u.is_system);
$$;
revoke all on function public.ai_spend_since(timestamptz, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.ai_spend_since(timestamptz, uuid, boolean, boolean) to service_role;
