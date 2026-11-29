-- Phase 3b: harvester (BUILD.md §9A, DECISIONS.md D-024). Free sources only; posts are read with Groq's free plan.
-- The tables (sources, source_runs, raw_posts, job_sightings, companies, recall_audits) exist since Phase 0.

-- ── raw_posts bookkeeping ────────────────────────────────
-- stage: captured → duplicate | filtered_out | queued_ai → done | not_job | failed | stale
alter table public.raw_posts
  add column attempts int not null default 0,
  add column processed_at timestamptz;
create index raw_posts_queue_idx on public.raw_posts (stage, posted_at desc) where stage in ('captured', 'queued_ai');
create index job_sightings_source_idx on public.job_sightings (source_id, seen_at desc);
create index sources_due_idx on public.sources (next_poll_at) where status in ('active', 'candidate');

-- ── Companies: one row per company key (mirrors lib/jobs/text.ts companyKey) ──
alter table public.companies add column name_key text generated always as (public.company_key(name)) stored;
create unique index companies_name_key_idx on public.companies (name_key);

/*
 * ingest_jobs(p), Phase 3b version. Same de-duplication as before (dedupe_key, or same company + city + title
 * similarity ≥ 0.9), plus:
 * - item.place: where the job was seen ("telegram:freshersdunia"); defaults to item.source. jobs.sources holds
 *   places, so seen_count ("posted in N places") counts channels and sites, not adapters.
 * - Only the employer's own board keeps an employer-ATS job alive: a lower-priority listing (JSearch, a Telegram
 *   post) that merges into it no longer refreshes last_seen_at or reopens it, so closed jobs close (§9A.6).
 * - Harvested fields: req, eligibility, deadline, years (kept when already set).
 * - A scam post copying a real job must never touch the real one: an item labelled likely_scam never merges into
 *   another job (it gets its own row under a "scam:" key, where reposts of the same scam still group), and the
 *   employer's own listing (priority 3) clears a scam label that ended up on a job earlier.
 * - Returns ids[] and created[] aligned with the input, so callers know which rows they made (job_sightings,
 *   and a post may only set the verdict of a job it created).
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
  new_skills text[];
  place text;
  keep_alive boolean;
  job_id uuid;
  made boolean;
  is_scam boolean;
  key text;
  ids jsonb := '[]'::jsonb;
  created jsonb := '[]'::jsonb;
begin
  for item in select value from jsonb_array_elements(p) loop
    pri := coalesce((item->>'apply_priority')::int, 1);
    made := false;
    new_skills := coalesce(array(select jsonb_array_elements_text(item->'skills')), '{}');
    place := coalesce(nullif(item->>'place', ''), item->>'source');
    is_scam := coalesce(item->>'verification', '') = 'likely_scam';
    key := case when is_scam then 'scam:' || (item->>'dedupe_key') else item->>'dedupe_key' end;
    job_id := null;
    select * into existing from public.jobs where dedupe_key = key;
    if not found and not is_scam then
      select j.* into existing from public.jobs j
      where j.added_by is null
        and j.company_key = public.company_key(item->>'company')
        and coalesce(j.city, '') = coalesce(item->>'city', '')
        and extensions.similarity(lower(j.title), lower(item->>'title')) >= 0.9
      order by extensions.similarity(lower(j.title), lower(item->>'title')) desc
      limit 1;
    end if;

    if found then
      keep_alive := existing.apply_priority < 3 or pri >= existing.apply_priority;
      update public.jobs j set
        last_seen_at = case when keep_alive then now() else j.last_seen_at end,
        is_active = case when keep_alive then true else j.is_active end,
        missed_crawls = case when keep_alive then 0 else j.missed_crawls end,
        sources = case when place = any(j.sources) then j.sources else j.sources || place end,
        seen_count = cardinality(case when place = any(j.sources) then j.sources else j.sources || place end),
        apply_url = case when pri > j.apply_priority then item->>'apply_url' else j.apply_url end,
        ats_type = case when pri > j.apply_priority then item->>'ats_type' else j.ats_type end,
        ats_board_token = case when pri > j.apply_priority then item->>'ats_board_token' else j.ats_board_token end,
        description = case when pri > j.apply_priority or j.description is null then coalesce(item->>'description', j.description) else j.description end,
        skills = case when pri >= j.apply_priority or cardinality(j.skills) = 0 then new_skills else j.skills end,
        seniority = case when pri >= j.apply_priority then item->>'seniority' else j.seniority end,
        employment_type = case when pri >= j.apply_priority then coalesce(item->>'employment_type', j.employment_type) else coalesce(j.employment_type, item->>'employment_type') end,
        apply_priority = greatest(j.apply_priority, pri),
        salary_min = coalesce(j.salary_min, (item->>'salary_min')::numeric),
        salary_max = coalesce(j.salary_max, (item->>'salary_max')::numeric),
        salary_currency = coalesce(j.salary_currency, item->>'salary_currency'),
        salary_period = coalesce(j.salary_period, item->>'salary_period'),
        salary_source = coalesce(j.salary_source, item->>'salary_source'),
        posted_at = coalesce(j.posted_at, (item->>'posted_at')::timestamptz),
        req = coalesce(j.req, nullif(item->'req', 'null'::jsonb)),
        eligibility = coalesce(j.eligibility, nullif(item->'eligibility', 'null'::jsonb)),
        deadline = coalesce(j.deadline, (item->>'deadline')::date),
        years_min = coalesce(j.years_min, (item->>'years_min')::numeric),
        years_max = coalesce(j.years_max, (item->>'years_max')::numeric),
        verification = case when pri >= 3 and j.verification in ('likely_scam', 'suspicious') then 'unverified' else j.verification end,
        scam_score = case when pri >= 3 then 0 else j.scam_score end,
        scam_reasons = case when pri >= 3 then '[]'::jsonb else j.scam_reasons end
      where j.id = existing.id;
      job_id := existing.id;
      updated := updated + 1;
    else
      insert into public.jobs (
        source, source_job_id, dedupe_key, title, company, company_domain, company_logo, country, city, location_raw, remote,
        employment_type, seniority, salary_min, salary_max, salary_currency, salary_period, salary_source, description,
        apply_url, ats_type, ats_board_token, posted_at, skills, apply_priority, sources, raw,
        req, eligibility, deadline, years_min, years_max, verification, scam_score, scam_reasons
      ) values (
        item->>'source', item->>'source_job_id', key, item->>'title', item->>'company', item->>'company_domain',
        item->>'company_logo', item->>'country', item->>'city', item->>'location_raw',
        coalesce(item->>'remote', 'unknown')::public.remote_type, item->>'employment_type', item->>'seniority',
        (item->>'salary_min')::numeric, (item->>'salary_max')::numeric, item->>'salary_currency', item->>'salary_period',
        item->>'salary_source', item->>'description', item->>'apply_url', item->>'ats_type', item->>'ats_board_token',
        (item->>'posted_at')::timestamptz, new_skills, pri, array[place], item->'raw',
        nullif(item->'req', 'null'::jsonb), nullif(item->'eligibility', 'null'::jsonb), (item->>'deadline')::date,
        (item->>'years_min')::numeric, (item->>'years_max')::numeric,
        coalesce(nullif(item->>'verification', ''), 'unverified'), coalesce((item->>'scam_score')::numeric, 0),
        coalesce(nullif(item->'scam_reasons', 'null'::jsonb), '[]'::jsonb)
      )
      on conflict (dedupe_key) do nothing
      returning id into job_id;
      if job_id is null then
        select j.id into job_id from public.jobs j where j.dedupe_key = key;
      else
        inserted := inserted + 1;
        made := true;
      end if;
    end if;
    ids := ids || coalesce(to_jsonb(job_id), 'null'::jsonb);
    created := created || to_jsonb(made);
  end loop;
  return jsonb_build_object('inserted', inserted, 'updated', updated, 'ids', ids, 'created', created);
end;
$$;
revoke all on function public.ingest_jobs(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_jobs(jsonb) to service_role;

/*
 * record_sightings(p): [{job_id, raw_post_id, source_id, place}]. One row per (job, post), and the place joins
 * jobs.sources so seen_count counts it. Used for first posts and for reposts of the same post elsewhere.
 * Like ingest_jobs, a sighting never refreshes or reopens an employer-ATS job.
 */
create or replace function public.record_sightings(p jsonb)
returns int
language plpgsql
set search_path = ''
as $$
declare
  item jsonb;
  pl text;
  n int := 0;
begin
  for item in select value from jsonb_array_elements(p) loop
    insert into public.job_sightings (job_id, raw_post_id, source_id)
    values ((item->>'job_id')::uuid, (item->>'raw_post_id')::uuid, nullif(item->>'source_id', '')::uuid)
    on conflict do nothing;
    pl := nullif(item->>'place', '');
    update public.jobs j set
      last_seen_at = case when j.apply_priority >= 3 then j.last_seen_at else now() end,
      sources = case when pl is null or pl = any(j.sources) then j.sources else j.sources || pl end,
      seen_count = cardinality(case when pl is null or pl = any(j.sources) then j.sources else j.sources || pl end)
    where j.id = (item->>'job_id')::uuid;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.record_sightings(jsonb) from public, anon, authenticated;
grant execute on function public.record_sightings(jsonb) to service_role;

/*
 * claim_due_sources: picks sources whose next poll is due and leases them (next_poll_at moves ahead), so two
 * overlapping ticks never poll the same source. Tier A first.
 */
create or replace function public.claim_due_sources(p_kinds text[], p_limit int, p_lease_minutes int default 20)
returns setof public.sources
language sql
set search_path = ''
as $$
  update public.sources s
  set next_poll_at = now() + make_interval(mins => p_lease_minutes)
  where s.id in (
    select x.id from public.sources x
    where x.status in ('active', 'candidate') and x.kind = any(p_kinds) and x.next_poll_at <= now()
    order by case x.tier when 'A' then 0 when 'B' then 1 when 'C' then 2 else 3 end, x.next_poll_at
    limit p_limit
    for update skip locked
  )
  returning s.*;
$$;
revoke all on function public.claim_due_sources(text[], int, int) from public, anon, authenticated;
grant execute on function public.claim_due_sources(text[], int, int) to service_role;

/*
 * find_official_job (§9A.4 step 5): the employer's own listing for a role a post mentions. Same company key,
 * compatible place, title trigram similarity; best first. Deterministic, no AI (D-024).
 */
create or replace function public.find_official_job(p_company text, p_title text, p_city text default null)
returns table (id uuid, apply_url text, title text, city text, score real)
language sql stable
set search_path = ''
as $$
  select j.id, j.apply_url, j.title, j.city, extensions.similarity(lower(j.title), lower(p_title)) as score
  from public.jobs j
  where public.company_key(p_company) <> ''
    and j.company_key = public.company_key(p_company)
    and j.added_by is null and j.is_active and j.apply_priority = 3
    and (p_city is null or j.city is null or j.city = p_city or j.remote = 'remote')
    and extensions.similarity(lower(j.title), lower(p_title)) >= 0.45
  order by score desc
  limit 3;
$$;
revoke all on function public.find_official_job(text, text, text) from public, anon, authenticated;
grant execute on function public.find_official_job(text, text, text) to service_role;

/* upsert_company (§9A.4 step 6): one row per company key; fills domain/ATS when first learned. Returns the id. */
create or replace function public.upsert_company(p_name text, p_domain text default null, p_ats_type text default null, p_ats_token text default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  cid uuid;
  d text := nullif(lower(p_domain), '');
begin
  if public.company_key(p_name) = '' then return null; end if;
  select c.id into cid from public.companies c
  where c.name_key = public.company_key(p_name) or (d is not null and c.domain = d)
  limit 1;
  if cid is null then
    insert into public.companies (name, domain, ats_type, ats_token)
    values (p_name, d, p_ats_type, p_ats_token)
    on conflict do nothing
    returning id into cid;
    if cid is null then
      select c.id into cid from public.companies c where c.name_key = public.company_key(p_name);
    end if;
  else
    update public.companies c set
      domain = coalesce(c.domain, case when exists (select 1 from public.companies o where o.domain = d) then null else d end),
      ats_type = coalesce(c.ats_type, p_ats_type),
      ats_token = coalesce(c.ats_token, p_ats_token)
    where c.id = cid;
  end if;
  return cid;
end;
$$;
revoke all on function public.upsert_company(text, text, text, text) from public, anon, authenticated;
grant execute on function public.upsert_company(text, text, text, text) to service_role;

/* Per-source yield for the admin panel and candidate promotion (§9A.3, §9A.10). */
create or replace function public.harvester_source_stats(p_since timestamptz)
returns table (source_id uuid, posts int, job_posts int, jobs int, scams int)
language sql stable
set search_path = ''
as $$
  select s.id,
    (select count(*) from public.raw_posts r where r.source_id = s.id and r.fetched_at >= p_since)::int,
    (select count(*) from public.raw_posts r where r.source_id = s.id and r.fetched_at >= p_since and r.stage = 'done')::int,
    (select count(distinct js.job_id) from public.job_sightings js where js.source_id = s.id and js.seen_at >= p_since)::int,
    (select count(distinct js.job_id) from public.job_sightings js join public.jobs j on j.id = js.job_id
      where js.source_id = s.id and js.seen_at >= p_since and j.verification = 'likely_scam')::int
  from public.sources s;
$$;
revoke all on function public.harvester_source_stats(timestamptz) from public, anon, authenticated;
grant execute on function public.harvester_source_stats(timestamptz) to service_role;

/* Post text is kept 30 days; the hash stays so reposts are still recognised (and sightings keep their post). */
create or replace function public.purge_raw_post_text(p_days int default 30)
returns int
language sql
set search_path = ''
as $$
  with m as (
    update public.raw_posts set text = null, image_urls = '{}', links = '{}'
    where text is not null and fetched_at < now() - make_interval(days => p_days)
    returning 1
  )
  select count(*)::int from m;
$$;
revoke all on function public.purge_raw_post_text(int) from public, anon, authenticated;
grant execute on function public.purge_raw_post_text(int) to service_role;

/* Expiry: as before (D-013), plus harvested jobs close the day after their stated deadline (§9A.6). */
create or replace function public.expire_old_jobs()
returns int
language sql
set search_path = ''
as $$
  with m as (
    update public.jobs set is_active = false
    where is_active and added_by is null
      and (
        (apply_priority < 3 and coalesce(posted_at, first_seen_at) < now() - interval '45 days')
        or last_seen_at < now() - interval '45 days'
        or (apply_priority < 3 and deadline is not null and deadline < (now() at time zone 'Asia/Kolkata')::date)
      )
    returning 1
  )
  select count(*)::int from m;
$$;
revoke all on function public.expire_old_jobs() from public, anon, authenticated;
grant execute on function public.expire_old_jobs() to service_role;

-- Kill switches (admin dashboard). The harvester reads these before every tick.
insert into public.feature_flags (key, enabled, note) values
  ('harvester', true, 'Harvester: collect jobs from public posts and free job APIs (Phase 3b)'),
  ('harvester_telegram', true, 'Harvester source: public Telegram job channels'),
  ('harvester_feeds', true, 'Harvester source: job blog RSS feeds'),
  ('harvester_apis', true, 'Harvester source: Himalayas, Remote OK and HN "Who is hiring"'),
  ('harvester_career_pages', true, 'Harvester source: employer careers pages (schema.org JobPosting)'),
  ('harvester_ai', true, 'Read posts with Groq (free plan). Off: only posts with direct employer links are used')
on conflict (key) do nothing;
