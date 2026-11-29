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
- **Later phases:** Phase 3b's `HARVESTER_AI_DAILY_BUDGET_USD=5` doesn't fit inside $10/month. Revisit the harvester's AI budget (prefilter harder, Batch API, Haiku only) before starting Phase 3b. **Resolved by D-024:** the harvester's AI runs on Groq's free plan and costs $0.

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

## D-016 · 2026-11-28 · Phase 6 implementation notes (Chrome extension)
- **Auth:** Settings → "Generate extension token" creates `rst_` + 32 random bytes, shown once; only the SHA-256 hash is stored (users insert their own row through RLS; max 5 active). `extension_token_user()` maps a hash to a user, ignores revoked tokens and updates `last_used_at` at most every 5 minutes.
- **Secret key in `/api/extension/*`:** the extension has no Supabase session, and new projects sign JWTs with asymmetric keys we can't mint, so the handlers use the secret-key client after `withExtension()` verifies the token. Every query filters by that userId; integration tests check that a token can't reach another user's jobs, resumes, tasks or applications. The tailor-start logic moved to `lib/resume/start.ts` (shared with the web action) and checks job visibility explicitly.
- **Rate limit:** Postgres fixed window (`rate_limit_hit`), 120 requests per minute per token. AI calls also go through the normal quotas (`form_answer` 50/day, 500/month).
- **Matching the page to a job:** by ATS ids first (board token + job id, including Greenhouse `embed/job_app` links), then by the apply link. No AI. Unknown pages become a private job from the ATS API, or from the page text the extension read when the API isn't available.
- **What gets filled:** names, email, phone, location, LinkedIn/GitHub/website and current company/title come from the vault. Questions that match a standard answer (notice period, CTC, sponsorship, relocation, start date) use only what the user typed, and can pick a matching dropdown or radio option ("Yes, anywhere in India" → "Yes"). Open questions start empty. "Draft answers" calls `form_answer` (Haiku, same prompt and vault check as the Application Kit). `form_answer_long` (Sonnet) is not used, to protect the budget. Fields the user already typed into are kept.
- **Never filled:** diversity/EEO, disability, veteran and legal questions (refused by the extension, the filler and the API, with no AI call), checkboxes (consent), and custom dropdown widgets (comboboxes, e.g. Greenhouse's country picker), which are listed for the user to pick on the page. Website stays empty when the vault has no site (we don't guess GitHub).
- **Never submits:** the filler only sets values and fires input/change/blur. It never calls click, submit or requestSubmit; a unit test scans the extension source for those calls, and the e2e fixtures record any submit event or submit click (there are none).
- **Logging the application:** the content script notes the user's own submit (`isTrusted`) and then a confirmation (URL like `/confirmation` or `/thanks`, or thank-you text once the form is gone). The background worker logs it (`via='extension'`, the chosen resume version) only if the side panel matched a job in that tab and the submit happened in the last 30 minutes.
- **Where it runs:** content-script matches are only Greenhouse, Lever and Ashby (plus `*.myworkdayjobs.com` when built with `WXT_WORKDAY=true`). LinkedIn, Indeed, Naukri, Glassdoor and Wellfound are excluded in the manifest and refused again at runtime.
- **Workday (6b):** field detection works on a saved "My Information" fixture (unit-tested). Workday's custom dropdowns and multi-step flow aren't automated. Off by default.
- **UI:** popup (connect, page support, tracker link) and side panel (resume picker or "Tailor now" with progress, editable values, grouped note for questions we don't answer, one primary "Fill the form"). Same tokens and `components/ui` as the web app. System fonts instead of Figtree/Fraunces, to keep the extension small.
- **Build:** WXT with `srcDir` set to the repo root so `@/lib/...` resolves the same as in the app (WXT pins `@` to `srcDir`). Auto-imports are off. The app origin is a build setting (`WXT_APP_URL`, default `http://localhost:3000`).

## D-017 · 2026-11-28 · Phase 7 implementation notes (market insights + Career Fit v2)
- **Skill demand is per role family:** BUILD.md's `skill_demand` key has no role, but "skills for Software Engineer jobs" needs one, so rows carry `family` (from `lib/jobs/roles.ts`; "all" = every job), plus `total` (sample size) and `prev_share`. Computed in TypeScript (role families live there) nightly at 05:00 IST and by `pnpm skill-demand`.
- **Window:** a job counts on its posted date (`posted_at`, else `first_seen_at`). Current = last 30 days, trend = share minus the share in the 30 days before (percentage points; shown only when it moved at least 5 points). Crawled jobs only (no private jobs), never likely scams. Thin data is dropped: a family/country needs 10 jobs, a city 30, and a skill must appear in 2 jobs.
- **"You have it":** canonical vault skills plus project tech.
- **Learning roadmap:** the top 5 in-demand skills the user lacks (first target role). Runs on Haiku + web search (about 3.5¢) instead of Sonnet to stay inside the $10 cap. The search sees only skill names, the role and the country. Every resource link must match a search result (others are dropped). Free resources only, by instruction.
- **Career Fit v2:** no more web research per run. The model sees the vault, real demand numbers and the user's best 12 matches (as J1…J12) and suggests roles. We attach from data: how many of the user's matches (score ≥ 50) fit each role, the sample jobs (refs mapped back to ids; unknown refs dropped), and pay: the 25th–75th percentile of salaries posted on those jobs (at least 3 INR yearly ranges), else a cached market-pulse range with its source, else nothing. About 1¢ per run. v1 results still display.
- **Deferred:** the hidden-jobs radar needs the news feed from the harvester (Phase 3b). The market pulse stays as the Phase 2 background cache and is no longer shown separately.

## D-018 · 2026-11-28 · Phase 8 implementation notes (cover letter, cold email, LinkedIn note)
- **Source material:** the tailored resume for that job (else the master resume from the vault), the job's requirements and description (wrapped as untrusted), and cached company intel when Phase 10 has it. Contact details are never sent to the model; the name and contact line are added to the file afterwards.
- **Same anti-fabrication rule as resumes:** every paragraph, the email and the note go through the resume's number/technology check (first person allowed). A draft that fails, or runs long, gets one fix round with the exact problems listed; whatever is still flagged is shown as "Check these before you send it". Downloads and the extension's cover-letter upload are blocked until the user edits or approves (as with bullets, D-014).
- **Limits enforced in code, not just asked for:** cover letter ≤ 250 words (trimmed by whole sentences if the model overruns), email ≤ 120 words with a subject ≤ 80 characters, note within its limit (200 or 300; 150–600 accepted). User edits over a limit are refused with the count.
- **Storage:** one current row per user + job + type (`cover_letter`, `cold_email`, `linkedin_note`) in `generated_docs`; rewriting replaces it. Steps return ids only.
- **Files:** cover letter as PDF (A4, Times, real text) and Word via `/api/render/letter/{id}/{pdf|docx}` (owner only, 409 while unverified).
- **Where it shows:** Application Kit step 2 (cover letter) and step 5 "Reach out (optional)". The extension attaches the cover letter PDF to a form's cover-letter upload and puts the text in a "Cover letter" text box. We never send emails or LinkedIn messages; the user copies them.
- **Cost:** about 2¢ for a cover letter (Sonnet, one fix round when needed) and about 2¢ for the email + note.

## D-019 · 2026-11-28 · Phase 9 implementation notes (salary reality check)
- **Order of sources (§14/E2):** (1) salaries posted on our crawled jobs for the role (title family match, level within one step, last 180 days, the city if it has 5+, else the country, in that country's currency); (2) Adzuna histogram; (3) JSearch estimated salary; (4) web search, only when fewer than 6 salaries were found. Adzuna and JSearch are built and unit-tested on sample responses and switch on when their keys are added (owner list).
- **Reality for India:** Indian employer ATS postings almost never publish pay (2 of 2,600 jobs today), so most Indian checks use web-sourced figures. These are labelled "web-sourced" and kept to "medium" confidence at best.
- **Never a number without a source:** each data point keeps its source (job link, Adzuna/JSearch label, or a web page that must be in the search results; figures from other pages, other currencies or with missing units are dropped). The range is the 25th–75th percentile of midpoints, weighted (an Adzuna bucket counts its salaries; a JSearch estimate counts as 3). The explanation (Haiku) may only repeat numbers we computed; otherwise a fixed sentence is used.
- **Confidence:** high = 15+ salaries, at least half from postings/Adzuna/JSearch; medium = 6+, or 4+ with 3 real ones; else low.
- **Display:** India in LPA (₹8.5 LPA, ranges like ₹6–9.5 LPA); other countries as yearly amounts in local currency. The ask is entered in LPA (India) or a yearly amount, and its position (below / within / above the typical range) is computed, not written by AI.
- **Cache:** `salary_cache` per (role, country, city, level), 7 days, shared, with no personal data. The user's ask is stored only in their own `generated_docs` copy.
- **Models:** `salary_web_data` falls back to Haiku + web search (about 3.6¢, cached), `salary_explain` runs on Haiku (under 0.1¢), both to protect the $10 cap. `salary_web_data` limits: 5/day, 20/month.

## D-020 · 2026-11-28 · Phase 10 implementation notes (company intel + interview prep)
- **Intel = cited facts only:** the brief is a list of one-sentence facts in ten topics (what they do, products, size, funding, recent news, layoffs/freezes, tech, hiring, employee sentiment marked anecdotal, reported interview process). Each fact must cite 1–3 pages from the search results; other links are removed, and a fact left with none is dropped. The search sees only the company, its domain, the role and the country.
- **Shared cache:** `company_intel` per company key, 7 days, readable by every signed-in user, written only with the secret key. A cache hit costs nothing and doesn't use the user's `company_intel` quota. If the intel quota runs out, prep uses the last brief even if stale.
- **Models (budget, D-002):** Grok is off, so intel runs on Haiku + up to 4 web searches (about 4–6¢ per company, shared) instead of Sonnet. Prep stays on Sonnet with prompt-mode structured output (D-010), about 4¢. Practice feedback runs on Haiku (under 0.1¢, about 10 s) so it can answer directly from a server action.
- **Prep grounding:** STAR stories cite vault bullet ids (short ids mapped back to real ones). A story with no real bullet is dropped; one that adds numbers or tools not in the vault is shown with "Check before using". Company questions must point at intel facts (F1…) and show those citations; without intel there are none.
- **Practice mode:** the better version may use the vault and what the user wrote in their answer, nothing else (same check). Attempts are saved per job.
- **Where:** `/jobs/{id}/prep` (linked from the job page and from tracker cards in Assessment/Interview) and a new "Interviews" page in the sidebar listing upcoming interviews and preps.
- **Toasts moved to the top centre:** at the bottom right they covered the vault's Save button (and stayed while hovered). This was the cause of the "flaky" vault e2e test.

## D-021 · 2026-11-28 · Phase 11 implementation notes (GitHub import)
- **Public repos only:** the user enters a username; we list their own public repos (forks and archived repos are shown and marked) through the GitHub REST API. `GITHUB_TOKEN` is optional and only raises the rate limit (60 → 5,000 requests an hour). For the repos they tick (up to 6 per run) we read languages, topics, stars/forks, dates and the README (wrapped as untrusted).
- **Drafts, never facts:** `github_project_draft` (Haiku, about 0.2¢ per repo) writes a name, one-line description, tech and 2–3 bullets. In code: a bullet with any number that isn't in the README/description and isn't the star/fork count is dropped, and tech must appear in the repo's languages, topics or README. Start = repo created month, end = last push (no end if pushed in the last 60 days).
- **Unusable until confirmed:** projects and bullets are saved through `saveVaultDraft()` as `source='github'`, `verified=false`. Every AI feature (tailoring, cover letters, answers, extension, interview prep, Career Fit, resume score, job matching) now loads the vault through `loadConfirmedVault()`, which leaves out unconfirmed items. The vault editor shows a "Draft from GitHub" note with "Looks right, use it", which confirms the project and its points on the next save.
- **Re-sync:** "Check for new repos" lists the account again. Repos already in the vault (matched by repo URL) are shown as "In your vault" and can't be picked, and the import skips them even if asked. One `github_imports` row per username keeps the last listing.
- **Runs as the user:** `save_vault` needs the user's session, so the import is a server action (GitHub calls and drafts run in parallel, a few seconds), not an Inngest job.
- **Limits:** BUILD.md §15 says "GitHub import runs 2/day, 5/month"; quotas count AI calls, so `github_project_draft` is 12/day and 30/month (about 2 runs of 6 repos a day).
- **Tests:** Playwright assertions now wait 10 s: under parallel load the dev server compiles actions on first use.

## D-022 · 2026-11-28 · Phase 12 implementation notes (hardening & launch)
- **Rate limits:** every AI call passes a per-user burst limit inside `checkQuota` (20 AI calls a minute; admins and system tasks exempt), on top of the per-task daily/monthly quotas. Non-AI actions that hit outside services use `withinRateLimit()` (GitHub listing 10/min, extension tokens 5/min, export 3/min); `/api/extension/*` keeps 120/min per token. All on the Postgres limiter.
- **Export / delete (Settings → Your data):** export is a zip (`/api/export`) built through the user's own RLS client: vault, preferences, resume versions, applications, generated docs, matches, uploads list, GitHub imports, token metadata (never hashes) plus the files in both storage buckets. Delete asks for the email, purges both buckets, then deletes the auth user (every user table cascades). AI usage rows keep counts and cost with `user_id` null.
- **System AI spend is now explicit (`ai_usage.is_system`):** found while building the admin dashboard. Deleted users' usage rows also have `user_id` null and were being counted against the $0.50 system daily budget, which blocked nightly requirement extraction. Backfilled for market_pulse/jd_extract.
- **Admin dashboard (`/admin`, 404 for non-admins):** budget vs the $10 cap, today and system spend, AI cost per day (one-series bar chart with per-model hover and a table view), top tasks, newest 50 users with last sign-in and AI cost, ingestion runs with run-now buttons (crawl, extract, skill demand, digest), ATS boards (toggle, test crawl without saving, add), feature flags (`digest_emails`, `workday_autofill`, `x_search`), recent errors. Harvester panel says it arrives with Phase 3b. No impersonation.
- **Error monitoring without a vendor:** `instrumentation.ts` `onRequestError` + extension API errors → `app_errors` (path without query string, method, message with emails/phone numbers scrubbed, digest). Shown on the admin dashboard. Sentry can be added later if needed.
- **Daily digest:** opt-in (Settings → Notifications), 08:00 IST via Inngest, up to 5 new matches (score ≥ 60, active, first seen since the last email). Resend REST API; without `RESEND_API_KEY` the job runs and sends nothing. One-click unsubscribe uses an HMAC of the user id (works signed out, can't be forged) plus `List-Unsubscribe` headers. `last_digest_at` isn't user-writable. Admin kill switch: `digest_emails` flag.
- **Email links use `token_hash`:** `/callback` now also verifies `token_hash` + `type` (Supabase's SSR email-link pattern), so a confirmation link opened in another browser or on a phone still works. The Supabase email templates need switching to it (owner list).
- **Performance (production build, from this machine to Mumbai):** `/jobs` about 220 ms, `/dashboard` about 270 ms server time (target < 1 s). Lighthouse (mobile): landing 98/100/100/100, dashboard 97/100/100/100 (performance / accessibility / best practices / SEO).
- **Journey test:** sign-up uses Supabase's real confirmation link (generated, not emailed: the built-in mailer only reaches team members) followed through `/callback`.

## D-023 · 2026-11-28 · Host on Vercel (free plan) instead of Cloudflare; no domain yet
The owner has no domain and chose Vercel. This replaces D-005 for hosting; the Cloudflare/OpenNext setup stays in the repo and in CI, so moving back needs no code changes.
- **Address:** the free `*.vercel.app` URL until a domain is bought. `APP_URL` is that URL. Supabase redirect URLs, the Inngest app URL and the extension build (`WXT_APP_URL`) use it too.
- **Region `bom1` (Mumbai)** in `vercel.json`, next to the Supabase project (`ap-south-1`). The default US region would add about 200 ms to every database call.
- **Functions:** Hobby allows 300 s per function. `app/api/inngest/route.ts` sets `maxDuration = 300`, so each Inngest step may use all of it. Active CPU is capped at 4 hours a month on Hobby; network waits don't count.
- **`next.config.ts`:** the Cloudflare dev helper (`initOpenNextCloudflareForDev`) now runs only under `next dev`, never during a production build (it would start the Workers emulator for nothing). Verified: `pnpm build` passes.
- **Privacy page:** the host is `LEGAL.host` in `app/(marketing)/legal.ts` ("Vercel"), so the page names the real host. Groq isn't listed: it never receives user data (D-024).
- **Email from Supabase:** sign-up emails still need a custom SMTP sender to reach people outside the Supabase team, and Resend needs a verified domain. Until there is a domain, only Supabase team members get confirmation emails.
- **Note:** Vercel's Hobby plan is for personal, non-commercial use. A paid product needs the Pro plan.

## D-024 · 2026-11-28 · Phase 3b: the harvester, free (Groq free plan, no server)
The owner asked for the harvester to cost nothing. BUILD.md §9A assumed an always-on server, a paid search API, Meta's API and a $5/day AI budget. The free version:
- **Runs inside the app as Inngest functions** (`inngest/functions/harvester.ts`), not on a separate server: `harvest-tick` every 30 min polls the sources that are due, `harvest-process` (after each capture and hourly) reads new posts, `harvest-daily` (03:30 IST) seeds sources, promotes or pauses candidates, checks for yield drops and purges post text older than 30 days. The code is in `lib/harvester/`. About 600 Inngest steps a day, inside the free plan (50K/month). pg-boss and Crawlee aren't needed: `claim_due_sources()` leases due sources (`FOR UPDATE SKIP LOCKED`) and `lib/harvester/http.ts` does the polite fetching.
- **AI = Groq's free plan only.** `post_extract` runs on `openai/gpt-oss-20b` with `openai/gpt-oss-120b` as fallback; `scam_judge` the other way round. Strict JSON-schema outputs, reasoning effort low. Priced at $0 in `lib/ai/cost.ts`. Never a paid fallback: when the free allowance runs out (our own budget `HARVESTER_GROQ_DAILY_TOKENS` per model, default 150K of Groq's ~200K, or a 429), posts wait in `queued_ai` and expire after 72 h. Measured on real channels: about 1,500 tokens per post, so roughly 200 posts a day across both models.
- **Free tasks skip the dollar budgets.** A task whose every route costs $0 (`isFreeTask()`) can't add spend, so `checkQuota` doesn't stop it at the $10 cap or the system budget (otherwise job collection would stop for the rest of a month whenever the cap was reached). Burst and per-task limits still apply to user calls. If Groq ever moves to the paid tier, putting real prices in `cost.ts` brings the caps back by themselves.
- **Most posts need no AI.** In order: reposts (same `content_hash` after removing channel promo lines, handles and "fancy" Unicode letters, folded with NFKC) become sightings; the keyword prefilter drops courses and chatter; posts whose job links are all employer-ATS jobs are read from the ATS API. Harvested jobs carry a `req` built from the extraction, so the paid `jd_extract` never runs for them.
- **Sources (all free, each checked live on 2026-11-28):** 20 public Telegram channels through the logged-out `t.me/s/` preview (falls back to `telegram.me`, which serves the same page, when `t.me` is unreachable); 5 job-blog RSS feeds; Himalayas (India search), Remote OK and HN "Who is hiring?"; employer careers pages (schema.org `JobPosting`, or the ATS behind the page). Seeds are in `data/harvester-sources.json`; discovery adds Telegram channels (forwards and links), job blogs (as feed candidates) and ATS boards. Candidates are polled daily for 7 days, then kept if ≥ 30% of posts are jobs and ≤ 20% of those are scams.
- **New ATS boards:** Workable, SmartRecruiters (India only, details for the newest 25 per crawl) and Recruitee join Greenhouse/Lever/Ashby in `ats_boards` and the nightly crawl; boards found in posts are added there. **Left out:** Workday (its job API answers bots with a 429 challenge page, and we never work around bot protection), Remotive (its terms forbid showing its jobs behind a sign-up, which Raasta's feed is), web search and news (Brave Search has no free plan any more), Instagram (D-006), X/Grok (D-003), Common Crawl discovery and the weekly recall audit (its reference set was JSearch, a paid key). The last two are follow-up work.
- **Kept from Phase 3:** the nightly ATS crawl and the JSearch/Adzuna poller stay as they are (they work and are tested). BUILD.md §9A.1 said to move them into the harvester; on Inngest that would only move the same code.
- **Job API terms:** Himalayas and Remote OK jobs show "Listed on Himalayas / Remote OK" with a link back; Himalayas' `applicationLink` is used unchanged and its expiry becomes the job's deadline.
- **Links (§9A.4):** shorteners and unknown sites are followed; job-blog articles are opened (robots.txt permitting) for their outbound employer link; LinkedIn/Indeed/Naukri/Glassdoor/Wellfound and `lnkd.in` (now banned everywhere, user-added jobs included) are never fetched. Every hop is checked to be on the public internet. A link counts as the employer's own site only if its registrable domain starts with the company's name, a distinctive word of it or its initials; lookalikes (`infosys-careers.com`) and throwaway TLDs never do. Oracle Recruiting Cloud, PeopleStrong, TurboHire, Avature, Phenom and Eightfold count as employer ATS hosts.
- **Official listing (step 5) is deterministic:** `find_official_job()` matches company key + compatible city + title trigram similarity ≥ 0.5 among employer-ATS jobs. "Comment LINK" posts become sightings of the employer's own listing. The planned `official_link_match` AI task was dropped.
- **Places, not adapters:** `jobs.sources` now holds places (`telegram:freshersdunia`, `feed:freshersnow.com`, `jsearch`), so "posted in N places" counts channels. `record_sightings()` adds the `job_sightings` row and the place; `ingest_jobs()` returns ids and created flags.
- **Liveness fix (all sources):** only the employer's own board keeps an employer-ATS job alive. Before, a JSearch listing merging into a closed ATS job reopened it and refreshed `last_seen_at`; now a lower-priority merge only counts as a place. Harvested jobs close the day after their deadline, or after 45 days (D-013).
- **Scams (§9A.5):** weighted rule flags (fees, task/investment schemes, ID/bank/OTP requests, guaranteed jobs, personal email for a big brand, chat-only contact, unrealistic pay, forms or off-site links for big brands, unnamed company); an employer-direct link is the green flag. ≥ 0.6 (or a hard flag ≥ 0.45) → `likely_scam`; 0.3–0.6 → `scam_judge` decides (otherwise `suspicious`). Reasons are fixed phrases, never quotes. **A likely scam never merges into another job** (`ingest_jobs` gives it its own `scam:` row), and a post can only upgrade a job it merged into, so a scam copying a real listing can't hide it or inflate it. The employer's board clears a scam label. Labelled set: 60 synthetic posts (30 scam, 30 real) in `tests/fixtures/scam`, run in CI: ≥ 90% of scams flagged, ≤ 5% of real jobs. BUILD.md asks for ≥ 300; growing the set is follow-up work.
- **Personal data (§9A.9):** descriptions shown to users have phone numbers, email addresses and invite links removed; raw post text is admin-only and purged after 30 days (the hash stays for repost detection). Groq receives only public posts, never user data. Inngest step results are counts only.
- **Health alerts:** a page that loads but parses to nothing (when it used to have items), 3 failures in a row, or a 24 h yield 60% below the 7-day average → `app_errors` (admin dashboard) and, if `ALERT_TELEGRAM_*` is set, the owner's own Telegram bot. A source that keeps answering 403/451 is marked `blocked`; a feed whose domain changed hands is blocked at once.
- **Admin:** a Harvester section on `/admin` (AI status and today's tokens, posts by stage, candidate queue with promote/pause, sources with 7-day yield and scams, status control, add source, failed polls, run now). Kill switches are feature flags: `harvester`, `harvester_telegram`, `harvester_feeds`, `harvester_apis`, `harvester_career_pages`, `harvester_ai`.
- **Not verified yet (needs the owner's database and a deploy):** the migration (`...0020_harvester.sql`) is written and its SQL parses with Postgres's own parser, but it hasn't been pushed; `tests/integration/harvester.test.ts` and the 72-hour unattended run wait for that. The pipeline itself ran on two real channels with real Groq calls (in memory, no database).
