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
