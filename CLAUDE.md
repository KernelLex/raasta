@AGENTS.md

# Raasta: conventions for Claude Code

Full spec: **BUILD.md**. Owner decisions and spec deviations: **DECISIONS.md** (wins over BUILD.md). Status: **PROGRESS.md**.
Build one phase at a time. After each phase: `pnpm typecheck && pnpm lint && pnpm test` (+ integration/e2e), update PROGRESS.md, commit, then stop and report.

## Stack (as built)
- Next.js 16.4 App Router on **Vercel** (project `raasta`, region `hnd1` Tokyo, live at https://raasta-silk.vercel.app, D-023); the Cloudflare/OpenNext setup (D-005) still builds in CI. `proxy.ts` replaces middleware; `cacheComponents` is off (D-007).
- Supabase (project `raasta`, ref `vpozexaliiangcgrrlim`, Tokyo): migrations in `supabase/migrations`, push with `pnpm db:push`, regenerate types with `pnpm db:types`.
- Inngest for anything > ~10 s; progress goes to the `tasks` table → Realtime → `components/app/task-progress.tsx`.
- **Harvester (Phase 3b, D-024):** `lib/harvester/*` run by `inngest/functions/harvester.ts` (no separate server). AI on Groq's free plan only.
- pnpm workspace: root app + `harvester/` (placeholder; the harvester lives in `lib/harvester`) + `extension/` (WXT MV3; `srcDir` is the repo root so `@/lib` is shared).

## Rules (BUILD.md §19–20)
- TypeScript strict, no `any` in `lib/`. Zod at every boundary (env, API input, AI output, external API responses).
- Server Actions for mutations; route handlers only for `/api/inngest`, `/api/render`, `/api/extension`, `/api/export`, `/callback`.
- **AI:** only through `lib/ai` (`ai()` / `runAI`). One task per file in `lib/ai/tasks` with a prompt, zod schema and a mocked-provider unit test. Never call a provider SDK elsewhere. `runAI` always runs `checkQuota` and writes `ai_usage`.
- Model IDs only in `lib/ai/router.ts`; prices only in `lib/ai/cost.ts`. **Claude is Haiku only (D-025)**: never add another Claude model to a route.
- **Budget:** $10/month hard cap on all AI, admin included (D-002). Grok is off (`XAI_ENABLED=false`, D-003); Grok tasks fall back to Claude.
- **Groq (D-024):** only harvester tasks (`post_extract`, `scam_judge`) route there, priced $0; `isFreeTask()` lets them skip the dollar budgets. Never give a harvester task a paid fallback. Groq only ever sees public posts, never user data.
- **Harvester rules (§9A.9):** every fetch goes through `lib/harvester/http.ts` (public addresses only, ≤ 2 per host, robots.txt for blogs and careers pages); never work around a block or CAPTCHA; never fetch banned sites (`isBannedHost`). A likely scam never merges into another job; a post can only upgrade a job it merged into.
- Wrap JDs, web pages and READMEs with `wrapUntrusted()`. No user PII in search queries. Contact block stripped before critique.
- Never fabricate resume content; never auto-submit applications; never scrape LinkedIn/Indeed/Naukri/Glassdoor/Wellfound; no Meta API (D-006).
- `createAdminClient()` (secret key) only in Inngest functions, admin routes (after `requireAdmin()`), metering/rate limiting/error recording, the auth callback, account deletion, the signed unsubscribe page and `/api/extension/*` (via `withExtension()`, every query scoped to the verified userId, D-016). Everything else uses RLS-scoped clients.
- New tables: enable RLS and grant anon/authenticated explicitly (their default privileges are revoked). service_role gets DML on new tables and sequences through default privileges (migration 0021, D-026); new Supabase projects no longer grant it by themselves.
- Inngest steps return only ids/flags: never resume text or PII (Inngest stores step results).
- Large AI schemas use `structured: "prompt"` on the route (D-010).
- Tailored resumes: the model never writes headers/dates/companies; every version passes `checkProvenance()`; downloads 409 while anything is unverified.
- Vault writes go through `saveVaultDraft()` → `save_vault()` only. Jobs are written only via `ingest_jobs()` (secret key).
- AI features read the vault with `loadConfirmedVault()` (unconfirmed drafts, e.g. GitHub imports, are left out). Only the vault editor and onboarding use `loadVaultDraft()`.
- Background (no-user) AI calls are marked `ai_usage.is_system`; never infer "system" from `user_id is null` (deleted users' rows are null too).
- Scripts that import `server-only` modules run with `tsx --conditions=react-server`.
- Logs never contain resume text or PII. Test fixtures are synthetic people only; real resumes go in `tests/fixtures/private/` (gitignored).

## UI (BUILD.md §3A): minimal, cozy, very clean
- Only tokens from `lib/ui/tokens.css` (Tailwind's default palette is removed). Sizes: `text-meta/body/lead/section/title/hero`. Radii: `rounded-chip/control/card`.
- One `variant="primary"` button per view. Cards: border, no shadow. Lucide icons, stroke 1.5. Sentence case, no emoji.
- Use `components/ui/*` and `components/app/*`; check new screens on `/styleguide` and against §3A.5 before calling them done.
- Resume templates (Phase 4) are exempt: ATS rules win.

## Commands
- `pnpm dev` · `pnpm inngest:dev` (second terminal) · `pnpm build`
- `pnpm fixtures` (regenerate synthetic resumes) · `pnpm eval:parse` (real AI, ~7¢) · `pnpm eval:fit` (~5¢)
- `pnpm eval:tailor` (10 resume/job pairs, ~27¢)
- `pnpm ext:build` (Chrome extension → `extension/.output/chrome-mv3`; load unpacked). `WXT_APP_URL` sets the app origin, `WXT_WORKDAY=true` turns on Workday (6b). Extension code never clicks/submits (a unit test scans for it).
- `pnpm skill-demand` (recompute skill demand) · `pnpm crawl` (crawl all boards → embed → match) · `pnpm match-user <id>` · `pnpm tsx scripts/verify-boards.ts` (re-verify the board list)
- `pnpm test` · `pnpm test:integration` (`RUN_LIVE_AI=1` for the live checks) · `pnpm test:e2e` (`E2E_INNGEST=1 RUN_LIVE_AI=1` also runs the full journey, about 15¢)
- Performance and Lighthouse on a production build: `pnpm build && npx next start -p 3100`, then `pnpm tsx --conditions=react-server scripts/perf.ts` / `scripts/lighthouse.ts`
- `pnpm harvest` (one harvester cycle by hand: poll due sources, triage, read 20 posts with Groq; `--read 0` no AI, `--all` poll everything)
- Deploy: `vercel deploy --prod` (project linked in `.vercel/`; env vars live in the Vercel project, `.vercelignore` keeps `.env.local` out). `pnpm preview` / `pnpm deploy` are the Cloudflare path (needs `wrangler login`; on Windows Developer Mode, or CI)
