-- Phase 4: tailored resumes.
alter table public.resume_versions
  add column status text not null default 'ready',     -- generating | ready | failed
  add column task_id uuid,
  add column job_snapshot jsonb,                        -- title/company/req used, so the version stays explainable if the job changes
  add column keyword_coverage jsonb,                    -- { covered[], you_have[], gaps[] }
  add column updated_at timestamptz not null default now();
create index resume_versions_user_idx on public.resume_versions (user_id, created_at desc);
create trigger resume_versions_touch before update on public.resume_versions for each row execute function public.touch_updated_at();
