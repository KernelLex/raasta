# PROGRESS.md

## Phase checklist
- [x] **Phase 0: Foundation** (2026-11-28)
- [x] **Phase 1: Career Vault** (2026-11-28)
- [x] **Phase 2: Preferences, Resume Score, Career Fit v1** (2026-11-28)
- [x] **Phase 3: Job data layer + Job Feed** (2026-11-28)
- [x] **Phase 3b: Harvester, free edition** (2026-11-28, D-024; the live 72 h run waits for the migration push and deploy)
- [x] **Phase 4: Tailor Engine** (2026-11-28)
- [x] **Phase 5: Apply (web) + external jobs + tracker** (2026-11-28)
- [x] **Phase 6: Chrome extension** (2026-11-28; 6b Workday behind a flag)
- [x] **Phase 7: Market insights + Career Fit v2** (2026-11-28)
- [x] **Phase 8: E1 Cover letter + outreach** (2026-11-28)
- [x] **Phase 9: E2 Salary check** (2026-11-28)
- [x] **Phase 10: E3 Company intel + interview prep** (2026-11-28)
- [x] **Phase 11: E4 GitHub import** (2026-11-28)
- [x] **Phase 12: Hardening & launch** (2026-11-28; deploy and store listing wait on the owner list below)

## Phase 0: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Sign-up / login with email | ✅ | `tests/e2e/auth.spec.ts`: sign-in, wrong password, sign-out, sign-up validation |
| Sign-up / login with Google | ⏳ owner | Code + button ready; provider must be enabled in the Supabase dashboard |
| Verified email in `ADMIN_EMAILS` → admin; others not | ✅ | `tests/integration/security.test.ts` (listed / unlisted / unverified / demotion) |
| User can't change own role (or plan) | ✅ | `security.test.ts` |
| Test Claude call writes correct `ai_usage` row with cost | ✅ | `tests/integration/ai.test.ts` (`RUN_LIVE_AI=1`) |
| Test Grok call writes `ai_usage` row | ↪ D-003 | No xAI key; mocked-provider tests in `tests/unit/ai-run.test.ts` incl. Grok → Claude fallback |
| Free user over test quota → `QuotaExceededError`; admin not | ✅ | `ai.test.ts` (real DB) + `tests/unit/quota.test.ts` |
| RLS cross-user test | ✅ | `security.test.ts`: vault rows, profiles, ops tables, tasks, storage, signed-out visitors |
| `/styleguide` renders every token + base component in light & dark | ✅ | `/styleguide` + e2e screenshot |
| Token contrast test | ✅ | `tests/unit/contrast.test.ts` (WCAG AA, both themes) |
| Inngest + `tasks` + Realtime progress | ✅ | e2e with `E2E_INNGEST=1`: demo task runs to "Done" live |
| `/privacy` and `/terms` public | ✅ | Operator name + contact still placeholders (see below) |
| Cloudflare preview deploy | ⏳ owner | Build verified in CI; deploy needs `wrangler login` |

## Phase 1: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| 5 synthetic fixtures (fresher, intern, mid-level, two-column, DOCX) parse into correct sections | ✅ | `pnpm eval:parse`: 5/5, twice (~6.6¢ per full run) |
| Zero invented fields | ✅ | Same eval: every extracted value must appear in the source file |
| Parseability flags catch the two-column fixture | ✅ | Eval checks `multi_column` true only for it; DOCX table flagged |
| Missing-info list correct for each fixture | ✅ | `tests/unit/vault.test.ts` (true data) + eval (parsed data) |
| Edits persist | ✅ | `tests/integration/vault.test.ts` (ids stable, reorder, delete, RLS) + `tests/e2e/vault.spec.ts` (UI, reload) |
| Upload → parse → review → save works in the browser | ✅ | e2e with `E2E_INNGEST=1 RUN_LIVE_AI=1`, ~12 s |

## Phase 2: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Score is reproducible (deterministic part identical on re-run) | ✅ | `tests/unit/score.test.ts` (same inputs → identical score and fixes, for every fixture) |
| Every deduction has a fix message | ✅ | `score.test.ts` checks every part that loses points, across fixtures × file flags |
| Career Fit shows cited sources | ✅ | `pnpm eval:fit`: real research, 11 sources across sites, every URL from search results; pay only with a source |
| Onboarding flow completes end to end | ✅ | `tests/e2e/vault.spec.ts`: upload → review → checklist → preferences → dashboard score → /score |

## Phase 3: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| "Software Engineer, Bengaluru" + "Full Stack Developer, Remote" → ≥100 active, de-duplicated jobs | ✅ | `tests/integration/jobs.test.ts` (real crawl data, no duplicate company+title+place) + e2e feed (318 jobs) |
| Same job from 2 sources appears once | ✅ | `jobs.test.ts`: Greenhouse + JSearch versions → 1 row, employer link kept, `seen_count` 2 |
| Match breakdown adds up to the score | ✅ | unit (allocatePoints + scoreMatch), integration (every stored match), e2e (job page DOM) |
| Caps stop calls when reached | ✅ | `jobs.test.ts`: at cap → 0 calls + "daily_cap" run recorded; 1 left → exactly 1 call |
| `ingestion_runs` records every run | ✅ | every board crawl, failed fetch, cap skip and keyless skip writes a row (tested) |
| ≥50 seeded companies hiring in India or remote | ✅ | 95 verified live boards (56 with India roles) |

## Phase 3b: acceptance criteria (free edition, D-024)
| Criterion | Status | Evidence |
|---|---|---|
| A Telegram post listing 5 jobs → 5 jobs | ✅ | `tests/unit/harvester.test.ts`: fixture post (bold-Unicode text, 5 roles) → one free Groq call → 5 jobs; the 2 employer-ATS links are read from the ATS, a shortener is followed, a job-blog article is unwrapped to the employer link |
| The same job posted in 10 channels → 1 job with `seen_count = 10` | ✅ unit · ⏳ DB | Unit: 10 channels with different promo lines → one hash, one AI call, 1 job, 10 places (copies arriving before and after the read). `tests/integration/harvester.test.ts` runs the same on the real database once the migration is pushed |
| A "comment LINK" post gets its official ATS link automatically | ✅ | Unit: the post becomes a sighting of the employer's own listing (no second job). `find_official_job()` covered by the integration test |
| Scam set: ≥ 90% of scams flagged, ≤ 5% of real jobs flagged | ✅ | `tests/fixtures/scam/posts.json` (60 synthetic posts, 30/30), rules only, in CI. Smaller than BUILD.md's 300 (follow-up) |
| Changing a parser fixture triggers an alert within one cycle | ✅ | Unit: the Telegram fixture with renamed markup → 0 posts on a 200 page → `parser_broke` alert (→ `app_errors`, optional Telegram bot) |
| Daily spend within all caps | ✅ | AI is Groq's free plan only ($0, `isFreeTask`), never a paid fallback; own daily token budget per model; harvested jobs skip the paid `jd_extract` (unit + quota tests) |
| Real-world check | ✅ | Dry run on 2 live channels (80 posts) with real Groq calls, no database: 14 reposts caught, 1 course filtered, ~1,500 tokens a post; HCL, Amex, Infosys, KPMG, Mouser jobs resolved to the employers' own sites/ATS |
| Runs unattended 72 h with ≥ 150 Telegram channels, ≥ 100 IG, ≥ 1,500 ATS boards, X queries | ⏳ owner / changed | Needs the migration pushed and a deploy. Free edition starts with 20 verified channels + 5 feeds + 3 APIs and grows by discovery; IG and X are out (D-006, D-003); Workday is out (bot wall) |
| Recall audit ≥ 85% | ↪ later | Its reference set is JSearch (paid). Left for later (D-024) |

## Phase 4: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Eval on 10 synthetic (resume, JD) pairs: 0 provenance violations reaching "ok" | ✅ | `pnpm eval:tailor`: 0 violations (independent re-check), 0 unverified after the date fix |
| 100% single-page PDFs | ✅ | 10/10 one page (3 templates) |
| Text extractable from every PDF with all headings | ✅ | self-test on every PDF (unpdf): headings in order + contact details |
| ATS score after ≥ before in ≥ 9/10 | ✅ | 10/10 (e.g. 78→83, 86→90, 90→94); ~2.7¢ per resume |
| DOCX opens with the same content | ✅ | every bullet present in the DOCX text (mammoth), all 10 pairs + unit test |
| Unverified bullets block download until approved | ✅ | `tests/e2e/tailor.spec.ts`: 409 before approve, 200 after; other users get 404 |
| Live end to end | ✅ | e2e: upload → vault → real job → tailor (Inngest + Claude) → editor → download |

## Phase 5: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| A Greenhouse URL becomes a tailorable job | ✅ | `tests/integration/external-jobs.test.ts` (live): job page link and a company careers page with `gh_jid`, read via the Greenhouse API, `jd_extract` done |
| A Lever URL becomes a tailorable job | ✅ | same test: Lever single-posting API |
| A generic careers URL becomes a tailorable job | ✅ | same test: python.org job page read by Haiku `web_fetch` (~0.2¢) |
| A pasted LinkedIn JD becomes a tailorable job | ✅ | same test (~0.02¢); a LinkedIn *link* is refused with "paste the text" |
| Application rows link to the exact resume version | ✅ | `tests/e2e/apply.spec.ts`: kit → "Yes, I applied" → `applications.resume_version_id` = that version; tracker card links it. `tests/integration/applications.test.ts`: re-logging updates the same row; other users can't read or change it (RLS) |
| EEO-type questions are never auto-answered | ✅ | `tests/unit/applications.test.ts`: refused before any provider call; e2e shows the refusal in the kit |
| Tracker: drag between columns, stats, follow-ups | ✅ | e2e drags Applied → Interview and checks the database and the live stats |

## Phase 6: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| On saved fixtures of each ATS, all standard fields + resume upload fill correctly | ✅ | `tests/e2e/extension.spec.ts`: built extension in Chromium on Greenhouse, Lever and Ashby fixtures served at the real ATS URLs. Names, email, phone, location, links, current company/title and standard answers are filled, the page's own listeners see them, and a real PDF from `/api/extension/resume` is attached. `tests/unit/extension.test.ts`: field detection on all fixtures, including Workday (6b) |
| The extension never triggers submit | ✅ | e2e: the fixtures record no submit event, no submit click and no programmatic submit after filling, and the URL is unchanged. Unit: a source scan finds no click/submit/requestSubmit calls in the extension |
| Inactive on LinkedIn/Indeed/Naukri/Glassdoor | ✅ | e2e: the same form served at linkedin.com gets no content script, nothing is tagged or filled, and the side panel says "Nothing to fill here". Manifest excludes those hosts (unit) |
| Application logged after a manual submit | ✅ | e2e: Greenhouse (redirect to a confirmation page) and Ashby (thank-you message replaces the form) → `applications` row with `via='extension'` and the chosen `resume_version_id`; the side panel says it's in the tracker |
| Token auth, revocable, rate-limited; no cross-user access | ✅ | `tests/integration/extension-api.test.ts`: missing, malformed, unknown and revoked tokens get 401; other users' resumes, tasks, jobs and applications get 404; unverified resumes get 409; rate limiter; sensitive questions get no AI call. e2e: token generated in Settings and pasted into the popup |
| EEO/legal questions never filled | ✅ | unit + e2e: gender, race, veteran and disability fields stay empty even if a value is sent; consent checkboxes are untouched |

## Phase 7: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Skill demand numbers match a direct SQL count | ✅ | `tests/integration/insights.test.ts`: after `refreshSkillDemand`, the top 5 India skills' `job_count`, `total` and `share` equal direct count queries on `jobs`. Unit tests cover windows, families, trend and thin-data cut-offs |
| Roadmap links all come from search citations | ✅ | unit: links not in the search results are dropped. Live: every link in a real Haiku + web-search roadmap matches a search result (3.5¢) |
| Career Fit references real matching jobs | ✅ | unit: J-refs map to real ids and unknown refs are dropped; pay only from posted salaries. Live: every sample job is in the test user's own `job_matches` (1.1¢). e2e: the insights page links sample jobs to `/jobs/{id}` |
| Insights page | ✅ | `tests/e2e/insights.spec.ts`: demand with share, "You have it" / "To learn", sample size; learning plan with links; roles with match counts and posted-pay label |

## Phase 8: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Outputs pass the provenance check | ✅ | `tests/integration/letters.test.ts` (live, about 4¢): a real cover letter, cold email and LinkedIn note for a synthetic intern have no flagged facts. Unit: an invented "73%" gets one fix round; contact details never reach the model |
| Length limits enforced | ✅ | unit: over-long model output trimmed to 250 / 120 words, subject ≤ 80 characters, note ≤ its limit. Integration and e2e: user edits over a limit are refused (save disabled, server rejects) |
| Attached to the Application Kit | ✅ | `tests/e2e/letters.spec.ts`: cover letter and outreach in the kit; a flagged line blocks PDF/Word (409) until "It's true, approve", then both download. `tests/e2e/extension.spec.ts`: the extension attaches the cover letter PDF to the Greenhouse form's cover-letter upload |

## Phase 9: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Every number shown has a source | ✅ | `tests/integration/salary.test.ts`: every posted source is a real job with a salary, and source counts add up to the sample size. Unit: web figures without a search-result URL, in another currency or with missing units are dropped; an explanation with an unsourced number is replaced. Live (India, about 3.6¢): web sources all carry URLs |
| Confidence shown | ✅ | unit: high/medium/low rules (web-only never high). e2e: "Medium confidence" and "Based on 12 salaries: 4 posted on job listings, 8 web-sourced" |
| INR LPA formatting correct | ✅ | unit: ₹8.5 LPA, ₹10 LPA, ₹6–9.5 LPA, monthly and hourly converted to yearly; $/£ for other countries. e2e: range, median and "Your ask of ₹10 LPA is above the typical range" |
| Cache works | ✅ | integration: the second check returns the cached result with no model calls |

## Phase 10: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Every intel claim has a citation | ✅ | unit: links not in the search results are removed and uncited facts dropped. Live (`tests/integration/interview.test.ts`): every fact in a real brief has at least one URL from the search results. e2e: every fact shows numbered source links |
| Cache shared across users | ✅ | integration: user B gets user A's brief with no model call; both read it through RLS and neither can write it |
| STAR stories cite vault bullet ids | ✅ | unit: refs map to real bullet ids, invented refs drop the story, inflated stories are flagged. Live: every story's `source_ids` exist in the user's vault. e2e: each story shows the vault bullet it came from |
| Practice feedback works | ✅ | live: feedback with scores and a better version (under 0.1¢). Unit: the better version may only use vault or answer facts. e2e: practice history card, prefilled question |

## Phase 11: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Importing a public username creates unverified project drafts | ✅ | `tests/integration/github.test.ts`: two repos → two `source='github'`, `verified=false` projects with unverified bullets. Live: GitHub's public demo account (octocat) → one unverified draft. Unit: invented numbers dropped (README numbers and star counts kept), tech limited to what the repo uses |
| Nothing is usable in tailoring until confirmed | ✅ | integration: `loadConfirmedVault` has no projects and `startTailorFor` refuses ("Add some experience or projects…") while only drafts exist; after confirming, exactly that project and its points are used. e2e: "Draft from GitHub" note → "Looks right, use it" → save → `verified=true` in the database |
| Re-sync adds only new repos | ✅ | integration: after one new repo appears, listing marks the old ones "in your vault" and importing all three adds only the new one |

## Phase 12: acceptance criteria
| Criterion | Status | Evidence |
|---|---|---|
| Security test suite green | ✅ | `tests/integration/security.test.ts` + `security-launch.test.ts`: every user table private both ways (read, update, delete), shared caches read-only, ops tables (`app_errors`, `feature_flags`, `rate_limits`, `ai_usage`, `ingestion_runs`) and limiter/token RPCs invisible to users, role/plan/`last_digest_at` not user-writable, storage own-folder only, export contains only your data (no token hashes), digest opt-in with an unforgeable unsubscribe, delete purges files and every row and leaves other users alone, error records scrubbed. `extension-api.test.ts` covers the extension API |
| Lighthouse ≥ 90 on landing/dashboard | ✅ | `scripts/lighthouse.ts` on a production build (mobile): landing 98 · 100 · 100 · 100, dashboard 97 · 100 · 100 · 100 |
| Full e2e: signup → upload → score → feed → tailor → apply → tracker | ✅ | `tests/e2e/journey.spec.ts` (real Claude + Inngest, about 15¢): passed in 1.4 min |
| Rate limits, export/delete, privacy page, admin dashboard, digest, error monitoring | ✅ | unit (`quota`, `launch`), integration (`security-launch`), e2e (`launch.spec.ts`: admin 404 for non-admins, dashboard, flag toggle; digest opt-in, export zip, delete account) |
| Performance: feed < 1 s from cache | ✅ | `scripts/perf.ts` on a production build: `/jobs` about 220 ms, `/dashboard` about 270 ms |
| Chrome Web Store unlisted listing, production deploy | Owner | Code, listing text (`extension/store/listing.md`) and zip are ready; publishing and deploying need the owner's accounts (list below) |

## Launch (2026-11-29)
**Live at https://raasta-silk.vercel.app** (Vercel `hnd1`, Supabase project `vpozexaliiangcgrrlim` in Tokyo, D-023).
- Done: all 20 migrations on the new project (0021 fixes service_role grants, D-026), the `embed` function and its secret, every key on Vercel, Inngest through the Vercel integration, `ADMIN_EMAILS`, Supabase Site URL and redirect list, first board crawl, extension zip built for the live URL. Claude is Haiku only (D-025).
- First crawl: 95 boards, 0 errors, 11,876 postings fetched, 2,288 relevant jobs inserted, 2,363 embedded. First harvester cycle: 28 sources polled without errors, 1,114 posts captured, 62 jobs, 534 posts queued for Groq.
- Integration tests against the new project: 60 pass, 13 skipped (the live-AI ones, `RUN_LIVE_AI=1`). This includes the harvester suite, so Phase 3b's migration is verified on a real database.
- Speed on the live site (from India to Tokyo, synthetic user): `/jobs` warm median 544 ms, `/dashboard` 526 ms, landing 209 ms. A cold start adds about a second to the first request.

## After launch (2026-12-01)
- Live-site fixes from an end-to-end check of every section (D-028): progress screens poll as well as listen, JSON slips are repaired, letters keep "8.9" and "B.Tech" whole, one company-research job per company, dates in IST.
- Wide layout (D-029): pages use the width of the screen, with side columns and two- or three-column lists on wide screens; checked at 1920, 1440, 1280 and 390 px on a production build (`scripts/layout-shots.ts`), with no horizontal overflow.
- Matching fixes and fit advice (D-030): every active job is scored (was the newest 1000), progress while matches update, reframe and focus advice per job, automatic reframing in tailored resumes, decimal CGPA.
- CS3995 materials in `report/`: the 8-slide product deck is rebuilt in the app's own look (`report/build/deck.js`), with one prompt-engineering line per feature slide.

## Owner tasks still open
The step-by-step version is `WHAT-NEEDS-TO-BE-DONE.md`:
- **Email:** Supabase's built-in sender only reaches members of the Supabase organization, and template edits need custom SMTP (Resend, which needs a domain).
- **Google sign-in**, **Resend**, **privacy/terms operator and contact**, **Claude Console $10 limit**, **Chrome Web Store** (zip ready), **optional keys**.
- **Change the keys pasted in chat:** Groq, Claude, Supabase secret key, database password, access token.

## Notes for next phase
- Every phase in BUILD.md is built and deployed. Phase 3b's 72 h unattended run started at launch (2026-11-29); check `/admin` → Harvester after it.
- Harvester follow-ups (D-024): grow the scam set to 300 posts, a free reference set for the recall audit, Common Crawl board discovery, more seed channels (discovery adds candidates on its own).
- Re-run performance and Lighthouse against the live site: `PERF_URL=https://raasta-silk.vercel.app pnpm tsx --conditions=react-server scripts/perf.ts` (and `scripts/lighthouse.ts`).
