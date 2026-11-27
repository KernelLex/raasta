-- BUILD.md §7: data model. RLS policies live in the next migration.
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create type public.user_role   as enum ('user','admin');
create type public.item_source as enum ('resume_import','manual','github','ai_suggested');
create type public.app_status  as enum ('saved','preparing','applied','assessment','interview','offer','rejected','withdrawn','ghosted');
create type public.remote_type as enum ('onsite','hybrid','remote','unknown');

-- ── Users ─────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null,
  full_name text,
  role public.user_role not null default 'user',
  plan text not null default 'free',
  onboarding_step text not null default 'upload',   -- upload|review|missing|preferences|done
  last_seen_feed_at timestamptz,
  email_digest boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.preferences (
  user_id uuid primary key references public.profiles on delete cascade,
  countries text[] not null default '{IN}',
  cities text[] not null default '{}',
  remote_pref public.remote_type[] not null default '{onsite,hybrid,remote}',
  target_titles text[] not null default '{}',
  seniority text,
  years_experience numeric,
  salary_min numeric, salary_currency text default 'INR', salary_period text default 'year',
  open_to_relocate boolean default false,
  needs_visa_sponsorship boolean default false,
  notice_period_days int,
  employment_types text[] default '{full_time}',
  industries text[] default '{}',
  graduation_year int,
  degree text, branch text, cgpa numeric,
  updated_at timestamptz not null default now()
);

-- ── Career Vault ──────────────────────────────────────
create table public.vault_basics (
  user_id uuid primary key references public.profiles on delete cascade,
  full_name text, email text, phone text, location text,
  links jsonb not null default '[]',
  headline text, summary text,
  application_defaults jsonb not null default '{}'
);

create table public.experiences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  company text not null, title text not null, location text, employment_type text,
  start_date date, end_date date, is_current boolean default false,
  description text, source public.item_source not null, verified boolean not null default true,
  sort int not null default 0, created_at timestamptz default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  name text not null, url text, repo_url text, tech text[] default '{}',
  start_date date, end_date date, description text,
  source public.item_source not null, verified boolean not null default true,
  sort int not null default 0, embedding extensions.vector(384), created_at timestamptz default now()
);

create table public.bullets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  owner_type text not null check (owner_type in ('experience','project')),
  owner_id uuid not null,
  text text not null,
  metrics text[] default '{}',
  skills text[] default '{}',
  source public.item_source not null, verified boolean not null default true,
  sort int not null default 0, embedding extensions.vector(384)
);

create table public.education      (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, institution text, degree text, field text, start_date date, end_date date, grade text, details text, sort int default 0);
create table public.certifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, name text, issuer text, issued_on date, url text, sort int default 0);
create table public.achievements   (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, text text, date date, url text, sort int default 0);

create table public.skills_canonical (id serial primary key, name text unique not null, aliases text[] default '{}', category text);
create table public.user_skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  skill_id int references public.skills_canonical, raw_name text not null,
  level text, years numeric, source public.item_source not null, verified boolean default true
);

create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  storage_path text not null, file_name text, mime text,
  extracted_text text, parse_status text default 'pending',
  parse_result jsonb, parseability jsonb, created_at timestamptz default now()
);

create table public.missing_info (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  path text not null,
  message text not null, severity text not null,
  resolved boolean not null default false, created_at timestamptz default now()
);

-- ── Companies (harvester), created before jobs so jobs can reference it ──
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null, aliases text[] default '{}', domain text unique,
  careers_url text, ats_type text, ats_token text, country_hint text,
  created_at timestamptz default now()
);

-- ── Jobs (global, shared) ─────────────────────────────
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  source_job_id text,
  dedupe_key text unique not null,
  title text not null, company text not null, company_domain text, company_logo text,
  country text, city text, location_raw text, remote public.remote_type default 'unknown',
  employment_type text, seniority text, years_min numeric, years_max numeric,
  salary_min numeric, salary_max numeric, salary_currency text, salary_period text,
  salary_source text,
  description text, apply_url text, apply_options jsonb,
  ats_type text, ats_board_token text,
  posted_at timestamptz, first_seen_at timestamptz default now(), last_seen_at timestamptz default now(),
  is_active boolean not null default true,
  req jsonb,
  skills text[] default '{}',
  embedding extensions.vector(384),
  added_by uuid references public.profiles on delete cascade,
  raw jsonb,
  -- §9A additions (folded into the create instead of a later ALTER)
  company_id uuid references public.companies,
  verification text not null default 'unverified',
  scam_score numeric not null default 0,
  scam_reasons jsonb not null default '[]',
  seen_count int not null default 1,
  eligibility jsonb,
  deadline date,
  official_url text,
  last_checked_at timestamptz
);
create index on public.jobs using gin (skills);
create index on public.jobs (country, city);
create index on public.jobs (posted_at desc);
create index on public.jobs using hnsw (embedding extensions.vector_cosine_ops);

create table public.ats_boards (
  id serial primary key, company text, ats_type text not null, token text not null,
  country_hint text, active boolean default true, last_crawled_at timestamptz,
  discovered_from text,
  unique (ats_type, token)
);

create table public.ingestion_runs (
  id uuid primary key default gen_random_uuid(), source text, params jsonb,
  started_at timestamptz default now(), finished_at timestamptz,
  fetched int default 0, inserted int default 0, updated int default 0,
  errors jsonb default '[]', cost_usd numeric default 0
);

create table public.job_matches (
  user_id uuid references public.profiles on delete cascade,
  job_id uuid references public.jobs on delete cascade,
  score numeric not null, breakdown jsonb not null,
  explanation jsonb,
  state text not null default 'new',
  computed_at timestamptz default now(),
  primary key (user_id, job_id)
);

-- ── Harvester (§9A) ───────────────────────────────────
create table public.sources (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  handle text not null,
  status text not null default 'candidate',
  tier text not null default 'B',
  poll_interval_min int not null default 360,
  next_poll_at timestamptz default now(),
  cursor jsonb not null default '{}',
  quality jsonb not null default '{}',
  discovered_from text, country_hint text,
  last_success_at timestamptz, last_error text, consecutive_failures int not null default 0,
  unique (kind, handle)
);

create table public.source_runs (
  id bigserial primary key, source_id uuid references public.sources on delete cascade,
  started_at timestamptz default now(), finished_at timestamptz,
  http_status int, items_found int default 0, items_new int default 0,
  error text, cost_usd numeric default 0
);

create table public.raw_posts (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.sources on delete set null,
  external_id text not null,
  url text, posted_at timestamptz, fetched_at timestamptz default now(),
  text text, image_urls text[] default '{}', links text[] default '{}',
  content_hash text not null,
  stage text not null default 'captured',
  extraction jsonb, error text,
  unique (source_id, external_id)
);
create index on public.raw_posts (stage, fetched_at);
create index on public.raw_posts (content_hash);

create table public.job_sightings (
  job_id uuid references public.jobs on delete cascade,
  raw_post_id uuid references public.raw_posts on delete cascade,
  source_id uuid references public.sources on delete set null,
  seen_at timestamptz default now(),
  primary key (job_id, raw_post_id)
);

create table public.recall_audits (
  id bigserial primary key, run_at timestamptz default now(),
  segment text, sample_size int, found int, recall numeric, misses jsonb
);

create table public.scam_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  job_id uuid not null references public.jobs on delete cascade,
  reason text, created_at timestamptz default now(),
  unique (user_id, job_id)
);

-- ── Outputs ───────────────────────────────────────────
create table public.resume_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  job_id uuid references public.jobs on delete set null,
  kind text not null check (kind in ('master','tailored')),
  title text, template text not null default 'classic',
  doc jsonb not null,
  provenance jsonb not null,
  ats_score numeric, score_breakdown jsonb, score_before numeric,
  critique jsonb, page_count int,
  pdf_path text, docx_path text,
  parent_id uuid references public.resume_versions,
  created_at timestamptz default now()
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  job_id uuid references public.jobs on delete set null,
  resume_version_id uuid references public.resume_versions,
  cover_letter_id uuid,
  status public.app_status not null default 'saved',
  via text check (via in ('web','extension','manual')),
  applied_at timestamptz, next_action_at timestamptz, notes text,
  created_at timestamptz default now(), updated_at timestamptz default now()
);

create table public.generated_docs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  job_id uuid references public.jobs on delete set null,
  type text not null,
  content jsonb not null, created_at timestamptz default now()
);

-- ── Shared caches ─────────────────────────────────────
create table public.company_intel (company_key text primary key, brief jsonb, citations jsonb, fetched_at timestamptz, cost_usd numeric);
create table public.salary_cache  (key text primary key, data jsonb, sources jsonb, fetched_at timestamptz);
create table public.skill_demand  (skill text, country text, city text, window_days int, job_count int, share numeric, trend numeric, computed_at timestamptz, primary key (skill, country, city, window_days));
create table public.market_pulse  (key text primary key, summary jsonb, citations jsonb, fetched_at timestamptz);

-- ── Ops ───────────────────────────────────────────────
create table public.ai_usage (
  id bigserial primary key, user_id uuid references public.profiles on delete set null,
  task text not null, provider text not null, model text not null,
  input_tokens int, output_tokens int, cached_tokens int,
  tool_calls jsonb, cost_usd numeric not null default 0,
  latency_ms int, ok boolean not null, error text, created_at timestamptz default now()
);
create index on public.ai_usage (user_id, created_at desc);
create index on public.ai_usage (created_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles on delete cascade,
  type text not null, status text not null default 'queued',   -- queued|running|done|failed
  progress int default 0, message text, result jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);

create table public.extension_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  token_hash text not null unique, label text,
  created_at timestamptz default now(), last_used_at timestamptz, revoked_at timestamptz
);

create table public.github_imports (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles on delete cascade, username text, repos jsonb, imported_at timestamptz default now());
