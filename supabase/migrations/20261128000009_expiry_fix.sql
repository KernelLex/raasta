-- Employer ATS postings stay open as long as they're on the board (liveness via mark_board_misses).
-- The 45-day age rule applies to aggregator jobs, and to anything not seen for 45 days (DECISIONS.md D-013).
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
      )
    returning 1
  )
  select count(*)::int from m;
$$;
revoke all on function public.expire_old_jobs() from public, anon, authenticated;
grant execute on function public.expire_old_jobs() to service_role;

-- Users may store the lazily generated match explanation on their own match rows.
grant update (explanation) on public.job_matches to authenticated;
