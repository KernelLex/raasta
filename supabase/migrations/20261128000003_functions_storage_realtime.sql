-- Triggers, usage helpers, storage buckets and Realtime.

-- ── New auth user → profile row ───────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── updated_at ────────────────────────────────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at = now(); return new; end; $$;

create trigger preferences_touch  before update on public.preferences  for each row execute function public.touch_updated_at();
create trigger applications_touch before update on public.applications for each row execute function public.touch_updated_at();
create trigger tasks_touch        before update on public.tasks        for each row execute function public.touch_updated_at();

-- ── AI spend helpers for the quota gate (server-only) ──
-- Sum of cost since a time; p_user null = everyone, p_exclude_admins = only non-admin users.
create or replace function public.ai_spend_since(p_since timestamptz, p_user uuid default null, p_exclude_admins boolean default false)
returns numeric
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(u.cost_usd), 0)
  from public.ai_usage u
  left join public.profiles p on p.id = u.user_id
  where u.created_at >= p_since
    and (p_user is null or u.user_id = p_user)
    and (not p_exclude_admins or (u.user_id is not null and p.role <> 'admin'));
$$;

create or replace function public.ai_task_count_since(p_user uuid, p_task text, p_since timestamptz)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select count(*) from public.ai_usage
  where user_id = p_user and task = p_task and ok and created_at >= p_since;
$$;

revoke all on function public.ai_spend_since(timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function public.ai_task_count_since(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.ai_spend_since(timestamptz, uuid, boolean) to service_role;
grant execute on function public.ai_task_count_since(uuid, text, timestamptz) to service_role;

-- ── Storage: private buckets, path = {user_id}/... ────
insert into storage.buckets (id, name, public)
values ('uploads', 'uploads', false), ('resumes', 'resumes', false)
on conflict (id) do nothing;

create policy "own files: read" on storage.objects for select to authenticated
  using (bucket_id in ('uploads','resumes') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own files: delete" on storage.objects for delete to authenticated
  using (bucket_id in ('uploads','resumes') and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Realtime: task progress ───────────────────────────
alter publication supabase_realtime add table public.tasks;
