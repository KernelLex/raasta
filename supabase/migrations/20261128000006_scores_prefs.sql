-- Phase 2: resume score cache, profile embedding, system-spend helper.

-- One row per user: the AI writing rubric (the deterministic parts are recomputed live).
create table public.resume_scores (
  user_id uuid primary key references public.profiles on delete cascade,
  vault_hash text not null,              -- rubric is valid only for this vault content
  rubric jsonb not null,                 -- resume_score_rubric output
  computed_at timestamptz not null default now()
);
alter table public.resume_scores enable row level security;
grant select on public.resume_scores to authenticated;
create policy resume_scores_select_own on public.resume_scores for select to authenticated using (user_id = (select auth.uid()));

-- Generated docs (career_fit etc.) are written by Inngest; users read their own.
-- (generated_docs already has full own-row CRUD from the security migration.)

-- Profile embedding for semantic job matching (Phase 3).
alter table public.vault_basics add column embedding extensions.vector(384), add column embedding_hash text;

-- AI spend: optionally only system calls (user_id is null), for the jobs/harvester budget.
drop function if exists public.ai_spend_since(timestamptz, uuid, boolean);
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
    and (not p_system_only or u.user_id is null);
$$;
revoke all on function public.ai_spend_since(timestamptz, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.ai_spend_since(timestamptz, uuid, boolean, boolean) to service_role;
