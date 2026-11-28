-- Company matching ignores legal/filler words, so "Razorpay Software Private Limited" (Greenhouse)
-- and "Razorpay" (JSearch) are the same company for de-duplication. Mirrors lib/jobs/text.ts companyKey().
create or replace function public.company_key(name text)
returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(lower(coalesce(name, '')),
      '\m(private|limited|pvt|ltd|inc|incorporated|llc|llp|corp|corporation|co|company|technologies|technology|tech|software|labs|solutions|services|india|global|group|holdings|plc|gmbh)\M', '', 'g'),
    '[^a-z0-9]', '', 'g');
$$;

alter table public.jobs drop column company_key;
alter table public.jobs add column company_key text generated always as (public.company_key(company)) stored;
create index jobs_company_key_idx on public.jobs (company_key);


-- ingest_jobs uses the same key for its similarity match.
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
begin
  for item in select value from jsonb_array_elements(p) loop
    pri := coalesce((item->>'apply_priority')::int, 1);
    new_skills := coalesce(array(select jsonb_array_elements_text(item->'skills')), '{}');
    select * into existing from public.jobs where dedupe_key = item->>'dedupe_key';
    if not found then
      select j.* into existing from public.jobs j
      where j.added_by is null
        and j.company_key = public.company_key(item->>'company')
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
        skills = case when pri >= j.apply_priority or cardinality(j.skills) = 0 then new_skills else j.skills end,
        seniority = case when pri >= j.apply_priority then item->>'seniority' else j.seniority end,
        employment_type = case when pri >= j.apply_priority then coalesce(item->>'employment_type', j.employment_type) else coalesce(j.employment_type, item->>'employment_type') end,
        apply_priority = greatest(j.apply_priority, pri),
        salary_min = coalesce(j.salary_min, (item->>'salary_min')::numeric),
        salary_max = coalesce(j.salary_max, (item->>'salary_max')::numeric),
        salary_currency = coalesce(j.salary_currency, item->>'salary_currency'),
        salary_period = coalesce(j.salary_period, item->>'salary_period'),
        salary_source = coalesce(j.salary_source, item->>'salary_source'),
        posted_at = coalesce(j.posted_at, (item->>'posted_at')::timestamptz)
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
        (item->>'posted_at')::timestamptz, new_skills, pri, array[item->>'source'], item->'raw'
      )
      on conflict (dedupe_key) do nothing;
      inserted := inserted + 1;
    end if;
  end loop;
  return jsonb_build_object('inserted', inserted, 'updated', updated);
end;
$$;
revoke all on function public.ingest_jobs(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_jobs(jsonb) to service_role;
