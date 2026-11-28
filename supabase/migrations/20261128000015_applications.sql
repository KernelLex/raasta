-- Phase 5: applications for jobs outside Raasta ("Add manually") need their own company/role/link.
alter table public.applications
  add column company text,
  add column role text,
  add column job_url text;
create index applications_user_status_idx on public.applications (user_id, status, updated_at desc);
-- One application per job per user (manual ones have no job_id).
create unique index applications_user_job_unique on public.applications (user_id, job_id) where job_id is not null;

-- Candidate jobs now say whether the user added them (their own jobs skip the feed filters).
drop function if exists public.match_candidates(uuid, text[], int);
create or replace function public.match_candidates(p_user uuid, p_countries text[], p_limit int default 4000)
returns table (
  id uuid, title text, company text, country text, city text, remote public.remote_type, employment_type text,
  seniority text, years_min numeric, years_max numeric, salary_min numeric, salary_max numeric, salary_currency text,
  skills text[], req jsonb, eligibility jsonb, verification text, posted_at timestamptz, first_seen_at timestamptz,
  similarity double precision, added_by uuid
)
language sql stable
set search_path = ''
as $$
  select j.id, j.title, j.company, j.country, j.city, j.remote, j.employment_type, j.seniority, j.years_min, j.years_max,
         j.salary_min, j.salary_max, j.salary_currency, j.skills, j.req, j.eligibility, j.verification, j.posted_at,
         j.first_seen_at,
         case when j.embedding is null or vb.embedding is null then null
              else 1 - (j.embedding operator(extensions.<=>) vb.embedding) end,
         j.added_by
  from public.jobs j
  left join public.vault_basics vb on vb.user_id = p_user
  where j.is_active and j.verification <> 'likely_scam'
    and (j.added_by is null or j.added_by = p_user)
    and (j.country = any(p_countries) or j.remote = 'remote' or j.added_by = p_user)
  order by (j.added_by = p_user) desc nulls last, coalesce(j.posted_at, j.first_seen_at) desc
  limit p_limit;
$$;
revoke all on function public.match_candidates(uuid, text[], int) from public, anon, authenticated;
grant execute on function public.match_candidates(uuid, text[], int) to service_role;
