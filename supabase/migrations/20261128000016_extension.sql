-- Phase 6: Chrome extension (BUILD.md §12.3).

-- Users create their own tokens (only the SHA-256 hash is stored) and can rename/revoke them.
grant insert (user_id, token_hash, label) on public.extension_tokens to authenticated;
create policy extension_tokens_insert_own on public.extension_tokens for insert to authenticated
  with check (user_id = (select auth.uid()));
create index extension_tokens_user_idx on public.extension_tokens (user_id, created_at desc);

-- Bearer token → user. Revoked tokens fail. last_used_at is refreshed at most every 5 minutes.
create or replace function public.extension_token_user(p_hash text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare uid uuid;
begin
  update public.extension_tokens
     set last_used_at = now()
   where token_hash = p_hash and revoked_at is null
     and (last_used_at is null or last_used_at < now() - interval '5 minutes');
  select user_id into uid from public.extension_tokens where token_hash = p_hash and revoked_at is null;
  return uid;
end;
$$;
revoke all on function public.extension_token_user(text) from public, anon, authenticated;
grant execute on function public.extension_token_user(text) to service_role;

-- Fixed-window rate limiter (BUILD.md §16: "a Postgres-based limiter is fine").
create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
-- No grants to anon/authenticated: only the secret key touches it.

create or replace function public.rate_limit_hit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n int;
begin
  insert into public.rate_limits (key, window_start, count) values (p_key, w, 1)
  on conflict (key, window_start) do update set count = public.rate_limits.count + 1
  returning count into n;
  -- Old windows are cleaned up now and then.
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return n <= p_limit;
end;
$$;
revoke all on function public.rate_limit_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, int, int) to service_role;
