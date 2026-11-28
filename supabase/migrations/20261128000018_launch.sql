-- Phase 12: digest bookkeeping, error log, feature flags.

-- When we last emailed the user their daily digest. Not user-writable (column grants list stays as it was).
alter table public.profiles add column last_digest_at timestamptz;

-- Server errors (no request bodies, no PII): path, method, message, digest. Admin dashboard reads with the secret key.
create table public.app_errors (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null default 'server',
  path text,
  method text,
  message text,
  digest text
);
create index app_errors_at_idx on public.app_errors (at desc);
alter table public.app_errors enable row level security;

-- Admin-controlled switches (BUILD.md §15).
create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  note text,
  updated_at timestamptz not null default now()
);
alter table public.feature_flags enable row level security;
insert into public.feature_flags (key, enabled, note) values
  ('digest_emails', true, 'Send the daily "new jobs for you" email (needs RESEND_API_KEY)'),
  ('x_search', false, 'Grok X search for research tasks (Grok is off: D-003)'),
  ('workday_autofill', false, 'Workday in the extension (build with WXT_WORKDAY=true)');
-- No grants to anon/authenticated on either table: only the secret key (admin routes, Inngest) touches them.
