-- Phase 3: job data layer.

alter table public.jobs
  add column missed_crawls int not null default 0,
  add column apply_priority int not null default 0,          -- 3 employer ATS > 2 aggregator direct link > 1 other
  add column sources text[] not null default '{}',            -- every source that listed it ("posted in N places")
  add column company_key text generated always as (lower(regexp_replace(company, '[^a-zA-Z0-9]', '', 'g'))) stored;

create index jobs_company_title_trgm on public.jobs using gin (title extensions.gin_trgm_ops);
create index jobs_company_key_idx on public.jobs (company_key);
create index jobs_active_posted_idx on public.jobs (is_active, posted_at desc);
create index jobs_board_idx on public.jobs (ats_type, ats_board_token) where added_by is null;
create index job_matches_user_score_idx on public.job_matches (user_id, score desc);
create index ingestion_runs_source_started_idx on public.ingestion_runs (source, started_at desc);

/*
 * ingest_jobs(p): upserts normalised jobs with de-duplication (BUILD.md §9.3 step 3).
 * Same dedupe_key, or same company + title similarity ≥ 0.9 + same city → one row.
 * The higher-priority source wins the apply link (employer ATS > aggregator direct > other).
 * Called with the secret key only (Inngest / scripts).
 */
create or replace function public.ingest_jobs(p jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  item jsonb;
  existing public.jobs%rowtype;
  inserted int := 0;
  updated int := 0;
  pri int;
begin
  for item in select value from jsonb_array_elements(p) loop
    pri := coalesce((item->>'apply_priority')::int, 1);
    select * into existing from public.jobs where dedupe_key = item->>'dedupe_key';
    if not found then
      select j.* into existing from public.jobs j
      where j.added_by is null
        and j.company_key = lower(regexp_replace(item->>'company', '[^a-zA-Z0-9]', '', 'g'))
        and coalesce(j.city, '') = coalesce(item->>'city', '')
        and extensions.similarity(lower(j.title), lower(item->>'title')) >= 0.9
      order by extensions.similarity(lower(j.title), lower(item->>'title')) desc
      limit 1;
    end if;

    if found then
      update public.jobs j set
        last_seen_at = now(),
        is_active = true,
        missed_crawls = 0,
        sources = case when item->>'source' = any(j.sources) then j.sources else j.sources || (item->>'source') end,
        seen_count = cardinality(case when item->>'source' = any(j.sources) then j.sources else j.sources || (item->>'source') end),
        apply_url = case when pri > j.apply_priority then item->>'apply_url' else j.apply_url end,
        ats_type = case when pri > j.apply_priority then item->>'ats_type' else j.ats_type end,
        ats_board_token = case when pri > j.apply_priority then item->>'ats_board_token' else j.ats_board_token end,
        description = case when pri > j.apply_priority or j.description is null then coalesce(item->>'description', j.description) else j.description end,
        apply_priority = greatest(j.apply_priority, pri),
        salary_min = coalesce(j.salary_min, (item->>'salary_min')::numeric),
        salary_max = coalesce(j.salary_max, (item->>'salary_max')::numeric),
        salary_currency = coalesce(j.salary_currency, item->>'salary_currency'),
        salary_period = coalesce(j.salary_period, item->>'salary_period'),
        salary_source = coalesce(j.salary_source, item->>'salary_source'),
        posted_at = coalesce(j.posted_at, (item->>'posted_at')::timestamptz),
        employment_type = coalesce(j.employment_type, item->>'employment_type'),
        skills = case when cardinality(j.skills) = 0 then coalesce(array(select jsonb_array_elements_text(item->'skills')), '{}') else j.skills end
      where j.id = existing.id;
      updated := updated + 1;
    else
      insert into public.jobs (
        source, source_job_id, dedupe_key, title, company, company_domain, company_logo, country, city, location_raw, remote,
        employment_type, seniority, salary_min, salary_max, salary_currency, salary_period, salary_source, description,
        apply_url, ats_type, ats_board_token, posted_at, skills, apply_priority, sources, raw
      ) values (
        item->>'source', item->>'source_job_id', item->>'dedupe_key', item->>'title', item->>'company', item->>'company_domain',
        item->>'company_logo', item->>'country', item->>'city', item->>'location_raw',
        coalesce(item->>'remote', 'unknown')::public.remote_type, item->>'employment_type', item->>'seniority',
        (item->>'salary_min')::numeric, (item->>'salary_max')::numeric, item->>'salary_currency', item->>'salary_period',
        item->>'salary_source', item->>'description', item->>'apply_url', item->>'ats_type', item->>'ats_board_token',
        (item->>'posted_at')::timestamptz, coalesce(array(select jsonb_array_elements_text(item->'skills')), '{}'),
        pri, array[item->>'source'], item->'raw'
      )
      on conflict (dedupe_key) do nothing;
      inserted := inserted + 1;
    end if;
  end loop;
  return jsonb_build_object('inserted', inserted, 'updated', updated);
end;
$$;

/* A board's jobs that this crawl didn't see: count a miss; closed after 2 misses (BUILD.md §9.3 step 6). */
create or replace function public.mark_board_misses(p_ats text, p_token text, p_since timestamptz)
returns int
language sql
set search_path = ''
as $$
  with m as (
    update public.jobs
    set missed_crawls = missed_crawls + 1,
        is_active = (missed_crawls + 1) < 2 and is_active
    where added_by is null and ats_type = p_ats and ats_board_token = p_token and last_seen_at < p_since and is_active
    returning 1
  )
  select count(*)::int from m;
$$;

/* Jobs older than 45 days close (step 6). */
create or replace function public.expire_old_jobs()
returns int
language sql
set search_path = ''
as $$
  with m as (
    update public.jobs set is_active = false
    where is_active and added_by is null and coalesce(posted_at, first_seen_at) < now() - interval '45 days'
    returning 1
  )
  select count(*)::int from m;
$$;

/*
 * Candidate jobs for one user's feed, with semantic similarity to their profile embedding.
 * Hard country/remote filtering happens here; the rest of the scoring is in lib/jobs/match.ts.
 */
create or replace function public.match_candidates(p_user uuid, p_countries text[], p_limit int default 4000)
returns table (
  id uuid, title text, company text, country text, city text, remote public.remote_type, employment_type text,
  seniority text, years_min numeric, years_max numeric, salary_min numeric, salary_max numeric, salary_currency text,
  skills text[], req jsonb, eligibility jsonb, verification text, posted_at timestamptz, first_seen_at timestamptz,
  similarity double precision
)
language sql stable
set search_path = ''
as $$
  select j.id, j.title, j.company, j.country, j.city, j.remote, j.employment_type, j.seniority, j.years_min, j.years_max,
         j.salary_min, j.salary_max, j.salary_currency, j.skills, j.req, j.eligibility, j.verification, j.posted_at,
         j.first_seen_at,
         case when j.embedding is null or vb.embedding is null then null
              else 1 - (j.embedding operator(extensions.<=>) vb.embedding) end
  from public.jobs j
  left join public.vault_basics vb on vb.user_id = p_user
  where j.is_active and j.verification <> 'likely_scam'
    and (j.added_by is null or j.added_by = p_user)
    and (j.country = any(p_countries) or j.remote = 'remote')
  order by coalesce(j.posted_at, j.first_seen_at) desc
  limit p_limit;
$$;

/* Replace a user's computed matches, keeping saved/hidden states (BUILD.md §9.4). */
create or replace function public.replace_matches(p_user uuid, p jsonb)
returns int
language plpgsql
set search_path = ''
as $$
begin
  delete from public.job_matches m
  where m.user_id = p_user and m.state in ('new', 'seen')
    and m.job_id not in (select (x->>'job_id')::uuid from jsonb_array_elements(p) x);
  insert into public.job_matches (user_id, job_id, score, breakdown, computed_at)
  select p_user, (x->>'job_id')::uuid, (x->>'score')::numeric, x->'breakdown', now()
  from jsonb_array_elements(p) x
  on conflict (user_id, job_id) do update set score = excluded.score, breakdown = excluded.breakdown, computed_at = now(),
    explanation = case when public.job_matches.score = excluded.score then public.job_matches.explanation else null end;
  return jsonb_array_length(p);
end;
$$;

revoke all on function public.ingest_jobs(jsonb) from public, anon, authenticated;
revoke all on function public.mark_board_misses(text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.expire_old_jobs() from public, anon, authenticated;
revoke all on function public.match_candidates(uuid, text[], int) from public, anon, authenticated;
revoke all on function public.replace_matches(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_jobs(jsonb), public.mark_board_misses(text, text, timestamptz), public.expire_old_jobs(),
  public.match_candidates(uuid, text[], int), public.replace_matches(uuid, jsonb) to service_role;
