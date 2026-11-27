-- BUILD.md §7 RLS pattern + §15/§16. RLS is on for EVERY table.
-- Grants are explicit (not relying on Supabase's default grants); RLS then narrows rows.

-- ── Helper: is the current user an admin? ─────────────
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ── Lock everything down first ────────────────────────
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- ── profiles: own row; role/plan/email never user-writable ──
grant select on public.profiles to authenticated;
grant update (full_name, onboarding_step, last_seen_feed_at, email_digest) on public.profiles to authenticated;
create policy profiles_select_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ── User-owned tables: full CRUD on own rows ──────────
do $$
declare t text;
begin
  foreach t in array array[
    'preferences','vault_basics','experiences','projects','bullets','education','certifications',
    'achievements','user_skills','uploads','missing_info','resume_versions','applications',
    'generated_docs','github_imports'
  ] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_own', t);
  end loop;
end $$;

-- extension tokens: users can see and revoke their own; creation goes through a server action
grant select, update (revoked_at, label) on public.extension_tokens to authenticated;
create policy extension_tokens_select_own on public.extension_tokens for select to authenticated using (user_id = (select auth.uid()));
create policy extension_tokens_update_own on public.extension_tokens for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- tasks: read own (Realtime progress); written only by server/Inngest with the secret key
grant select on public.tasks to authenticated;
create policy tasks_select_own on public.tasks for select to authenticated using (user_id = (select auth.uid()));

-- job_matches: read own, change only the state column
grant select, update (state) on public.job_matches to authenticated;
create policy job_matches_select_own on public.job_matches for select to authenticated using (user_id = (select auth.uid()));
create policy job_matches_update_own on public.job_matches for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- scam reports: insert and read own
grant select, insert on public.scam_reports to authenticated;
create policy scam_reports_select_own on public.scam_reports for select to authenticated using (user_id = (select auth.uid()));
create policy scam_reports_insert_own on public.scam_reports for insert to authenticated with check (user_id = (select auth.uid()));

-- ── Global read-only caches ───────────────────────────
grant select on public.jobs to authenticated;
create policy jobs_select on public.jobs for select to authenticated
  using (added_by is null or added_by = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array['skills_canonical','company_intel','salary_cache','skill_demand','market_pulse'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
  end loop;
end $$;

-- ── Admin-only reads (writes only with the secret key) ──
do $$
declare t text;
begin
  foreach t in array array[
    'ai_usage','ingestion_runs','ats_boards','companies','sources','source_runs',
    'raw_posts','job_sightings','recall_audits'
  ] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())', t || '_admin_read', t);
  end loop;
end $$;

-- Future tables must opt in explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
