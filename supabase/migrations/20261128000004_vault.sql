-- Phase 1: Career Vault.

-- Partial dates: a resume that says "2023" must not become "Jan 2023". precision = 'year' | 'month'.
alter table public.experiences add column start_precision text, add column end_precision text;
alter table public.projects    add column start_precision text, add column end_precision text;
alter table public.education   add column start_precision text, add column end_precision text;
alter table public.certifications add column issued_precision text;
alter table public.achievements   add column date_precision text;

-- Stable rule code next to the human message.
alter table public.missing_info add column code text;

-- Uploads: 5 MB, PDF or DOCX only.
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
where id = 'uploads';

create index if not exists bullets_owner_idx on public.bullets (user_id, owner_type, owner_id, sort);
create index if not exists missing_info_user_idx on public.missing_info (user_id) where not resolved;

/*
 * save_vault(p): replaces the signed-in user's whole vault with the draft in one transaction.
 * Items keep their ids (upsert by id); items left out of the draft are deleted.
 * SECURITY INVOKER: runs as the user, so RLS still applies to every row.
 * The server prepares p (ids for new items, dates, metrics, canonical skills, missing info).
 */
create or replace function public.save_vault(p jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- basics
  insert into public.vault_basics (user_id, full_name, email, phone, location, headline, summary, links)
  select uid, b.full_name, b.email, b.phone, b.location, b.headline, b.summary, coalesce(b.links, '[]'::jsonb)
  from jsonb_populate_record(null::public.vault_basics, p->'basics') b
  on conflict (user_id) do update set
    full_name = excluded.full_name, email = excluded.email, phone = excluded.phone, location = excluded.location,
    headline = excluded.headline, summary = excluded.summary, links = excluded.links;

  -- experiences
  delete from public.experiences where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.experiences, p->'experiences') r);
  insert into public.experiences (id, user_id, company, title, location, employment_type, start_date, start_precision,
                                  end_date, end_precision, is_current, description, source, verified, sort)
  select r.id, uid, r.company, r.title, r.location, r.employment_type, r.start_date, r.start_precision,
         r.end_date, r.end_precision, coalesce(r.is_current, false), r.description, r.source, coalesce(r.verified, true), r.sort
  from jsonb_populate_recordset(null::public.experiences, p->'experiences') r
  on conflict (id) do update set
    company = excluded.company, title = excluded.title, location = excluded.location, employment_type = excluded.employment_type,
    start_date = excluded.start_date, start_precision = excluded.start_precision, end_date = excluded.end_date,
    end_precision = excluded.end_precision, is_current = excluded.is_current, description = excluded.description,
    source = excluded.source, verified = excluded.verified, sort = excluded.sort;

  -- projects
  delete from public.projects where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.projects, p->'projects') r);
  insert into public.projects (id, user_id, name, url, repo_url, tech, start_date, start_precision, end_date, end_precision,
                               description, source, verified, sort)
  select r.id, uid, r.name, r.url, r.repo_url, coalesce(r.tech, '{}'), r.start_date, r.start_precision, r.end_date, r.end_precision,
         r.description, r.source, coalesce(r.verified, true), r.sort
  from jsonb_populate_recordset(null::public.projects, p->'projects') r
  on conflict (id) do update set
    name = excluded.name, url = excluded.url, repo_url = excluded.repo_url, tech = excluded.tech,
    start_date = excluded.start_date, start_precision = excluded.start_precision, end_date = excluded.end_date,
    end_precision = excluded.end_precision, description = excluded.description, source = excluded.source,
    verified = excluded.verified, sort = excluded.sort;

  -- bullets (embedding is cleared when the text changes; Phase 3/4 re-embeds)
  delete from public.bullets where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.bullets, p->'bullets') r);
  insert into public.bullets (id, user_id, owner_type, owner_id, text, metrics, skills, source, verified, sort)
  select r.id, uid, r.owner_type, r.owner_id, r.text, coalesce(r.metrics, '{}'), coalesce(r.skills, '{}'), r.source,
         coalesce(r.verified, true), r.sort
  from jsonb_populate_recordset(null::public.bullets, p->'bullets') r
  on conflict (id) do update set
    owner_type = excluded.owner_type, owner_id = excluded.owner_id, metrics = excluded.metrics, skills = excluded.skills,
    source = excluded.source, verified = excluded.verified, sort = excluded.sort,
    embedding = case when public.bullets.text = excluded.text then public.bullets.embedding else null end,
    text = excluded.text;

  -- education
  delete from public.education where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.education, p->'education') r);
  insert into public.education (id, user_id, institution, degree, field, start_date, start_precision, end_date, end_precision,
                                grade, details, sort)
  select r.id, uid, r.institution, r.degree, r.field, r.start_date, r.start_precision, r.end_date, r.end_precision,
         r.grade, r.details, r.sort
  from jsonb_populate_recordset(null::public.education, p->'education') r
  on conflict (id) do update set
    institution = excluded.institution, degree = excluded.degree, field = excluded.field, start_date = excluded.start_date,
    start_precision = excluded.start_precision, end_date = excluded.end_date, end_precision = excluded.end_precision,
    grade = excluded.grade, details = excluded.details, sort = excluded.sort;

  -- certifications
  delete from public.certifications where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.certifications, p->'certifications') r);
  insert into public.certifications (id, user_id, name, issuer, issued_on, issued_precision, url, sort)
  select r.id, uid, r.name, r.issuer, r.issued_on, r.issued_precision, r.url, r.sort
  from jsonb_populate_recordset(null::public.certifications, p->'certifications') r
  on conflict (id) do update set
    name = excluded.name, issuer = excluded.issuer, issued_on = excluded.issued_on,
    issued_precision = excluded.issued_precision, url = excluded.url, sort = excluded.sort;

  -- achievements
  delete from public.achievements where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.achievements, p->'achievements') r);
  insert into public.achievements (id, user_id, text, date, date_precision, url, sort)
  select r.id, uid, r.text, r.date, r.date_precision, r.url, r.sort
  from jsonb_populate_recordset(null::public.achievements, p->'achievements') r
  on conflict (id) do update set
    text = excluded.text, date = excluded.date, date_precision = excluded.date_precision, url = excluded.url, sort = excluded.sort;

  -- skills
  delete from public.user_skills where user_id = uid
    and id not in (select r.id from jsonb_populate_recordset(null::public.user_skills, p->'user_skills') r);
  insert into public.user_skills (id, user_id, skill_id, raw_name, level, years, source, verified)
  select r.id, uid, r.skill_id, r.raw_name, r.level, r.years, r.source, coalesce(r.verified, true)
  from jsonb_populate_recordset(null::public.user_skills, p->'user_skills') r
  on conflict (id) do update set
    skill_id = excluded.skill_id, raw_name = excluded.raw_name, level = excluded.level, years = excluded.years,
    source = excluded.source, verified = excluded.verified;

  -- missing info: recomputed on every save
  delete from public.missing_info where user_id = uid;
  insert into public.missing_info (user_id, path, code, message, severity)
  select uid, r.path, r.code, r.message, r.severity
  from jsonb_populate_recordset(null::public.missing_info, p->'missing_info') r;
end;
$$;

revoke all on function public.save_vault(jsonb) from public, anon;
grant execute on function public.save_vault(jsonb) to authenticated;
