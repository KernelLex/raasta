# DECISIONS.md

Owner decisions and deviations from BUILD.md. When this file and BUILD.md disagree, this file wins. Newest entries go at the bottom.

---

## D-001 · 2026-11-28 · The app is called "Raasta"
- `NEXT_PUBLIC_APP_NAME="Raasta"`. "AI Career Assistant" in BUILD.md is a description, not the brand.
- The harvester user agent becomes `RaastaBot/1.0 (+https://<domain>/bot)` once there is a domain.

## D-002 · 2026-11-28 · Hard AI spend cap: $10 a month in total, admins included
The owner's budget is at most $10/month on the Claude API, and Grok on a free plan only.
- **New env `MONTHLY_AI_HARD_CAP_USD=10`.** Once the month's `sum(ai_usage.cost_usd)` reaches it, **every** AI call stops, the admin's included. This overrides BUILD.md §15 ("admin = no caps") for this one limit only. Admins still bypass per-task quotas, the daily global budget and the free-user budget.
- Lower defaults: `DAILY_GLOBAL_AI_BUDGET_USD=1`, `FREE_USER_MONTHLY_AI_BUDGET_USD=0.5`.
- Backstop outside the app: a $10 monthly spend limit in the Claude Console.
- **Later phases:** Phase 3b's `HARVESTER_AI_DAILY_BUDGET_USD=5` doesn't fit inside $10/month. Revisit the harvester's AI budget (prefilter harder, Batch API, Haiku only) before starting Phase 3b.

## D-003 · 2026-11-28 · No xAI key yet: Grok is optional, Claude covers its tasks
The owner can't add an xAI key right now.
- **New env `XAI_ENABLED=false`.** `XAI_API_KEY` is optional in `lib/env.ts` and required only when `XAI_ENABLED=true`.
- While Grok is off, the router sends its tasks here:

| Task | Instead of Grok |
|---|---|
| `recruiter_critique` | Claude Sonnet 5.5, same recruiter prompt, contact block still stripped |
| `market_pulse`, `company_intel` | Claude Sonnet 5.5 + `web_search` (capped `max_uses`, cached 7 days as before) |
| `salary_explain` web fallback | Claude + `web_search` |
| `x_grok` harvester source | off; X posts come only from search-API snippets (`site:x.com`) in Phase 3b |

- **New env `CLAUDE_WEB_SEARCH_DAILY_CAP=10`** ($0.01 per search).
- The Phase 0 check "a test Grok call writes a correct `ai_usage` row" becomes: the xAI wrapper is unit-tested against a mocked client. The live test waits until a key exists.
- Turning Grok on later means adding the key and setting `XAI_ENABLED=true`, with no code changes.

## D-004 · 2026-11-28 · Supabase project and database access
- Project `raasta`, ref `ourxrqurpqpctmkakcsc`, region `ap-south-1` (Mumbai), created with the Supabase CLI.
- Migrations are pushed with the Supabase CLI (`supabase link` + `supabase db push`), so `.env.local` also holds `SUPABASE_PROJECT_REF` and `SUPABASE_DB_PASSWORD` (local only).
- Email signups require confirmation (Supabase default, verified). That's what makes the `ADMIN_EMAILS` rule safe.

## D-005 · 2026-11-28 · Host on Cloudflare Workers, not Vercel
- The Next.js app runs on Cloudflare Workers through the OpenNext adapter (`@opennextjs/cloudflare`, `wrangler.jsonc`, `open-next.config.ts`). Replaces "on Vercel" in BUILD.md §2, §3, §6 and §17 ("Deploy a Vercel preview" → "deploy a Cloudflare preview").
- No R2 incremental cache yet (pages are per-user and dynamic). Secrets go in with `wrangler secret put`.
- **Windows:** the OpenNext build needs to create symbolic links, which Windows blocks unless Developer Mode is on. CI (`.github/workflows/ci.yml`, Linux) runs the Cloudflare build on every push instead, and deploys can run from there too.
- Watch in later phases: `@react-pdf/renderer`, `pdf-lib`, `unpdf`, `mammoth` and `docx` must work on Workers with `nodejs_compat`. If one doesn't, render in an Inngest step or a Supabase Edge Function.
- The harvester (§9A) still needs an always-on host (Railway / Fly.io / small VPS). Workers can't run long crawls.

## D-006 · 2026-11-28 · No Meta / Instagram Graph API
The owner can't use Meta's API. `instagram_graph` is dropped from §9A.2 and the Meta env vars from §4. Instagram coverage comes from:
1. **Search-API snippets** (`site:instagram.com` hiring queries, via `SEARCH_API_PROVIDER`), resolved to the official listing (§9A.4 step 5), the same way as LinkedIn.
2. **Cross-posts:** the same job pages post to Telegram channels and blogs, which the harvester reads anyway.
3. **`instagram_vendor` (Apify)** stays possible but is off (`APIFY_DAILY_BUDGET_USD=0`) under the $10/month cap (D-002).
The Phase 3b target "≥ 100 IG pages/hashtags" becomes "IG covered via search snippets + cross-posts". The recall audit (§9A.8) measures whether that's enough.

## D-007 · 2026-11-28 · Next.js 16.4: `cacheComponents` off, `proxy.ts` instead of middleware
- `create-next-app` now turns on Cache Components, which makes every cookie read outside a `<Suspense>` boundary a build error. Nearly every page here reads the signed-in user, so it's off. It can be adopted per route later if speed needs it.
- Next 16 renamed `middleware.ts` to `proxy.ts`. Session refresh and route guarding live there (`lib/supabase/proxy.ts`).

## D-008 · 2026-11-28 · Phase 0 implementation notes
- **Claude server tools:** `web_search_20260209` / `web_fetch_20260209` (the current versions for Sonnet/Haiku 5.5) instead of the `_20260318` names in §8.2.
- **Refusal fallback:** Sonnet 5.5 calls go through the beta endpoint with `fallbacks: "default"` (server-side fallback on refusals). Cost is computed from the model that actually answered.
- **shadcn/ui:** components are written by hand in shadcn's style (cva + tailwind-merge) in `components/ui`, instead of running the shadcn CLI, so they use only the §3A tokens. Tailwind's default palette is removed in `app/globals.css`, so off-token colors don't exist.
- **Tests:** `pnpm test` = unit tests (no network, CI-safe). `pnpm test:integration` = real Supabase (+ one live Claude call with `RUN_LIVE_AI=1`). `pnpm test:e2e` = Playwright against the dev server (+ the Inngest/Realtime demo with `E2E_INNGEST=1`).
- **Admin rule:** checked on every sign-in (password sign-in and `/callback`). It also demotes when an email is removed from `ADMIN_EMAILS`.
- **Extra env:** `NEXT_PUBLIC_GOOGLE_SIGNIN` hides the Google button until the provider is on; `INNGEST_DEV=1` for local runs.

## D-009 · 2026-11-28 · Sign-up emails need our own email sender before launch
Supabase's built-in email sender only delivers to the project's own team members, a few per hour. Confirmation emails to real users need custom SMTP. Plan: Resend, moved from Phase 12 to "before inviting any users". Until then: sign up with a team-member email, or create test users with the Supabase admin API (what the tests do).

## D-010 · 2026-11-28 · "Prompt" JSON mode for schemas too big for strict structured outputs
The API rejected `parse_resume`'s strict schema ("compiled grammar is too large"). Routes can now set `structured: "prompt"`: the JSON Schema goes into the system prompt, the reply is pulled out leniently, validated with zod, and retried once if it doesn't fit. Every attempt is logged and costed. Small schemas keep strict mode. Used by `parse_resume`; the Phase 1 eval passes 5/5 with it.

## D-011 · 2026-11-28 · Phase 1 implementation notes
- **One save path:** the vault editor and the import review both save through `save_vault(jsonb)`, a SECURITY INVOKER Postgres function. It replaces the user's whole vault in one transaction, upserts by id (so ids stay stable for Phase 4 provenance) and deletes items left out. RLS still applies.
- **Partial dates:** new `*_precision` columns ('year' | 'month'), so "2023" is never shown as "Jan 2023".
- **Missing-info messages are fixed text,** written in the rules (`lib/vault/missing-info.ts`). The `missing_info_suggest` Haiku pass (§8.1) isn't used: the rule messages are already specific, and it saves budget.
- **Skills:** alias list (`data/skill_aliases.json`, 138 skills, seeded into `skills_canonical`) first; only leftovers go to `skill_normalize` (Haiku), which can add new canonical skills. Non-skills ("hardworking") are dropped.
- **Imports merge into the vault:** re-importing adds new items and fills empty basics, and never overwrites what's already there.
- **Privacy in Inngest:** Inngest stores step return values on its servers, so pipeline steps return only ids/flags. Resume content stays in our database.
- **Tests no longer delete `ai_usage` rows** when cleaning up test users. Before this fix, about $0.07 of Phase 0/1 test spend was erased from the cap's accounting.

## D-012 · 2026-11-28 · Phase 2 implementation notes
- **Resume score** (`lib/scoring/resume-score.ts`) follows §11.1's weights. Parts without data yet are shown as *pending*, not as deductions: Relevance (no target role or no market data) and the 15-point writing review (until the AI rubric has run). Without an uploaded file, Parseability gets full marks, because resumes we generate pass every check.
- **AI writing rubric** runs in Inngest 60 s after the last vault save (debounced per user) and only when the scored text changed (content hash). The score page itself never triggers AI.
- **Relevance fixes** are merged into one line listing the missing in-demand skills, with "add the ones you've used; the rest are good to learn". Never "add" without having it.
- **Market pulse runs on Haiku + basic web search** (Grok off, D-003): about 3.7¢ per research run vs 13¢ on Sonnet, with better results after a prompt fix (specific named skills, 2+ different sources). Shared cache: 7 days per (role, country).
- **System AI budget:** new `SYSTEM_AI_DAILY_BUDGET_USD` (default $0.50) for AI work with no user (market pulse, Phase 3 job extraction). It also bounds web search spend, so `CLAUDE_WEB_SEARCH_DAILY_CAP` isn't enforced separately yet.
- **Career Fit v1** is on demand (button on /insights, live progress), limited to 2/day and 5/month for free users. Pay figures are shown only with a source URL that came from the web search results.
- New route `/score` (full breakdown and all fixes), linked from the dashboard.

## D-013 · 2026-11-28 · Phase 3 implementation notes
- **Employer boards first:** 95 boards verified live with India/remote jobs (`scripts/verify-boards.ts` → `data/ats_boards.seed.json`): 42 Greenhouse, 42 Ashby, 11 Lever. Ashby's public posting API is the one Ashby documents for embedding job boards, so the adapter is on. We only read postings; application endpoints are never called.
- **JSearch + Adzuna** adapters, query planner and daily caps are built and tested on saved/synthetic samples, but stay off without keys (each skipped run is still recorded in `ingestion_runs` as "disabled: no API key"). Keys are on the before-launch list.
- **De-duplication:** `ingest_jobs()` merges on dedupe_key, or same company + title similarity ≥ 0.9 + same city. Company matching ignores legal/filler words (`public.company_key()` = `companyKey()` in TS), because Greenhouse says "Razorpay Software Private Limited" while aggregators say "Razorpay". Higher-priority sources win the apply link (employer ATS > aggregator direct > other); `sources[]`/`seen_count` give "posted in N places".
- **Expiry:** employer-board jobs close after missing from their board for 2 crawls (they often stay open for months, so age alone doesn't close them). The 45-day age rule applies to aggregator jobs and to anything not seen for 45 days.
- **Relevance filter:** keep jobs in the users' countries, plus remote jobs that are global or India-friendly (India/APAC/worldwide). Remote jobs that name another region in the location *or title* (MENA, EMEA, US, Europe…) are dropped. Multi-location jobs use their first relevant location.
- **Matching additions beyond §9.4's formula:** a role-family gate (a Software Engineer seeker doesn't see sales/finance jobs); roles 2+ levels above the person's level are hidden; when a job has only 1–3 detectable skills and no extracted requirements, its skills coverage is pulled toward neutral (no 40/40 from two keywords). Breakdown points are integers that add up exactly to the score (largest-remainder rounding).
- **Skills in job text:** found deterministically from the same dictionary (soft skills ignored; ambiguous words like "next", "rest", "express", "excel" not used as skill signals). `jd_extract` (Haiku, **Batch API**, 50% off, ~0.02¢ per job) runs only for jobs that appear in someone's matches, within `SYSTEM_AI_DAILY_BUDGET_USD`.
- **AI output lists:** strict structured outputs don't enforce `maxItems`, so every AI reply now has over-long arrays trimmed to the schema before zod validation (`trimArraysToSchema`).
- **Embeddings:** Supabase Edge Function `embed` (gte-small), protected by a shared secret header (new API keys aren't JWTs), 8 texts per call (resource limits). Cosine similarities sit around 0.75 (unrelated) to 0.95, and the matcher maps that range to 0–1.
- **Verified badge (until Phase 3b's scam scoring):** jobs whose apply link is the employer's own ATS board show "Verified".
- **Cloudflare note:** Inngest steps run inside the Worker. Crawl/match steps need the Workers Paid plan's CPU limits (the free plan's 10 ms isn't enough); from Phase 3b the harvester service does the polling.

## D-014 · 2026-11-28 · Phase 4 implementation notes (Tailor Engine)
- **The model can't touch facts it shouldn't.** It only writes the summary, the bullets and the skills grouping. Company, title, dates, project names, education, certifications and contact details are copied from the vault by id (`lib/resume/assemble.ts`). Vault items use short ids (E1, E1.B2) in prompts; they're mapped back before checking.
- **Provenance rules (`lib/resume/provenance.ts`), stricter than §10.4 in two places:** a bullet may only cite sources from the *same* role/project (no moving achievements between jobs), and number words count ("six engineers" is checked like "6"). Numbers are normalised ("40%" = "40 percent", "10k" = "10,000", lakh/crore). Years from the item's own dates are allowed ("since 2023"), and the summary may use any vault date. Technologies may come from the cited bullets, the project's tech or the user's own skills (spec rule). Skills-list and project-tech items not in the vault are removed automatically rather than flagged.
- **Approvals:** "It's true, approve" marks a bullet approved; a bullet the user edits counts as approved ("Edited by you"). Approvals survive re-saves while the text is unchanged. Downloads (`/api/render/...`) return 409 while anything is unverified; the inline preview always works.
- **Candidate selection** uses skill overlap (0.6) + word overlap with the job text (0.4) instead of embedding similarity for the second part: deterministic, instant, and good enough at this size.
- **Page fit:** up to 3 AI trims, then deterministic trimming. The recruiter-critique fix pass is kept only if it doesn't lower the ATS score (by more than 2), add unverified bullets, or break the one-page/self-test checks.
- **Critique runs on Claude Sonnet** while Grok is off (D-003), with the contact block removed.
- **Templates:** Classic (Times), Modern and Compact (Helvetica), standard PDF fonts, hyphenation turned off (a split "li-nkedin.com" breaks ATS parsing). Standard fonts only cover Latin text, so "₹" prints as "INR".
- **Files:** the pipeline stores PDF/DOCX in the `resumes` bucket; downloads are rendered from the saved document so they always match the editor.
- **Deferred:** per-bullet "regenerate" (§10.5). The editor has edit, remove, "Show source" and approve; regenerate adds AI cost per click and can come later.
- **Cost:** about 2.5¢ per tailored resume (rewrite + critique + fix pass, with prompt caching).
- **Cloudflare:** react-pdf and pdf-lib rendering inside the Worker is still to be confirmed on a real deploy (D-005); fallback is rendering in the Inngest step only.

## D-015 · 2026-11-28 · Phase 5 implementation notes (apply flow, external jobs, tracker)
- **Adding a job from outside Raasta:** links are classified first (`lib/jobs/external-url.ts`). LinkedIn/Indeed/Naukri/Glassdoor/Wellfound links are refused (D-006); people paste the job text instead. Greenhouse/Lever/Ashby job links are read from the ATS's public single-job API (no AI). Company careers pages that wrap Greenhouse (`?gh_jid=`) are mapped to the board through jobs we already crawl. Any other page is read by Haiku with `web_fetch` (~0.2¢), pasted text by Haiku (~0.02¢). Then `jd_extract` runs right away (not via Batch) so the job is tailorable at once.
- **User-added jobs are private:** `added_by = user`, `source = "user"`, never shown to others, never expired by crawls. They skip the feed's hard filters (country, role family, seniority): the person chose that job, so it always gets a score and appears first.
- **Standard answers** (notice period, CTC, work authorisation, relocation, start date, links, location) are typed by the user once and stored in `vault_basics.application_defaults`. AI never writes them; questions about them point back to the user's own answers.
- **Sensitive questions are never answered** (§12.1): gender, caste, religion, race/ethnicity, disability, veteran status, age/date of birth, marital status, criminal record, signatures, "I certify/declare" and consent statements. `classifyQuestion()` refuses these before any AI call (unit-tested: no provider call is made).
- **Drafted answers** (Haiku, under 0.3¢ for a full set; 0.08¢ for two questions in the live test) use only vault facts, with contact details removed, and every answer goes through the same summary provenance check as the tailored resume. Anything not traceable shows "Check this" with the reason.
- **Applications:** one row per (user, job), unique index. "Yes, I applied" records the exact `resume_version_id` that was open in the kit. Manual entries (jobs from elsewhere) store `company`, `role` and `job_url` directly on the row.
- **Tracker columns:** Saved, Preparing, Applied, Assessment, Interview, Offer, and **Closed** (rejected, ghosted and withdrawn grouped together, with the exact status still shown in the card menu). Seven columns instead of nine keeps the board scannable. Dragging drops into the column under the pointer; the card's status menu is the keyboard path.
- **Follow-ups:** a "Follow up on" date per card; ones due within a day show on the dashboard under Next steps.
- **Cover letter** stays hidden in the kit until Phase 8 (E1).
- **Crawl miss detection now uses the database clock** for the crawl start time. Using the server clock let a slightly fast clock mark every just-seen job as missed.
