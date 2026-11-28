-- Phase 7: skill demand per role family (BUILD.md §13). "all" = every job in the country/city.
-- city '' = the whole country. Computed nightly from jobs.skills (lib/insights/skill-demand.ts).
delete from public.skill_demand;
alter table public.skill_demand drop constraint skill_demand_pkey;
alter table public.skill_demand
  add column family text not null default 'all',
  add column total int not null default 0,      -- jobs in the window (the denominator)
  add column prev_share numeric;                -- share in the previous window (trend = share - prev_share)
update public.skill_demand set country = coalesce(country, ''), city = coalesce(city, '');
alter table public.skill_demand alter column country set not null, alter column city set not null, alter column city set default '';
alter table public.skill_demand add primary key (skill, family, country, city, window_days);
create index skill_demand_lookup_idx on public.skill_demand (family, country, city, share desc);
