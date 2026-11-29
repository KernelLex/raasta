# What needs to be done

All of Raasta is built, including the job harvester (Phase 3b, free edition). What's left are **accounts, keys and settings** that only the owner can do. The site runs on **Vercel** for now (no domain needed, DECISIONS.md D-023).

Do them roughly in this order. Tick each box when done.

---

## 1. Keys, database and the Vercel deploy
- [x] Vercel project `raasta` created and linked (account tfthushaar). Region Mumbai, next to the database.
- [x] `GROQ_API_KEY` set on Vercel (the harvester's free AI).
- [ ] Put these in `.env.local` (one per line, `NAME=value`). Supabase keys are in Supabase → Project Settings → API Keys:
  - `NEXT_PUBLIC_SUPABASE_URL` (`https://ourxrqurpqpctmkakcsc.supabase.co`), `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`
  - `EMBED_FUNCTION_SECRET` (the secret your Supabase `embed` function checks)
  - `ANTHROPIC_API_KEY` (use the **new** key from step 7)
  - `ADMIN_EMAILS` (your email, so you get the admin dashboard)
  - `SUPABASE_DB_PASSWORD` (to push the database changes)
- [ ] Then ask Claude to "push the migration and deploy". That copies the keys to Vercel (never printed), pushes `supabase/migrations/20261128000020_harvester.sql`, deploys, and sets `APP_URL` to the site's `*.vercel.app` address.
- [ ] Open the site and check that sign-in works.

## 2. Inngest (background work)
Inngest runs resume reading, tailoring, the nightly job crawl, the daily email and the harvester.
- [ ] Easiest: Vercel → the `raasta` project → Integrations → add **Inngest**. It sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` and syncs on every deploy. (Or create an app at inngest.com, copy both keys into Vercel, and point it at `https://<vercel url>/api/inngest`.)
- [ ] Check that the scheduled jobs appear: harvester every 30 min, crawl (2 am), harvester daily (3:30 am), extraction (4 am), skill demand (5 am), daily email (8 am). All times IST.

## 3. Supabase email settings
- [ ] Supabase → Authentication → URL Configuration:
  - Site URL: `https://<vercel url>`
  - Redirect URLs: add `https://<vercel url>/callback`
- [ ] Supabase → Authentication → Email Templates. In **Confirm signup** and **Magic link**, change the link to:
  `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=email`
- [ ] Custom SMTP (Resend, step 5) once you have a domain. Until then Supabase only emails people on your Supabase team.

## 4. Google sign-in
- [ ] In Google Cloud Console, create an **OAuth client** of type Web application.
- [ ] Add this redirect URI: `https://ourxrqurpqpctmkakcsc.supabase.co/auth/v1/callback`
- [ ] Copy the Client ID and Client Secret into Supabase → Authentication → Providers → Google, and turn it on.
- [ ] Set `NEXT_PUBLIC_GOOGLE_SIGNIN=true` on Vercel and deploy again.

## 5. Resend for emails (needs a domain)
Used for the optional daily "new jobs for you" email and for sign-up emails.
- [ ] Buy a domain when you're ready, add it to Vercel, then create a Resend account and add the DNS records it shows you.
- [ ] Set `RESEND_API_KEY` and `EMAIL_FROM="Raasta <jobs@<your domain>>"`, and update `APP_URL` and the Supabase URLs to the domain.

## 6. Your name and contact email on the privacy, terms and bot pages
- [ ] Open `app/(marketing)/legal.ts`. Replace `operator` with your name (or company) and `contact` with the email people should write to.
- [ ] Deploy again.

## 7. Spending limit and fresh keys
- [ ] console.anthropic.com → Settings → Limits: set a **$10 monthly limit** (the app already stops itself at $10).
- [ ] **Create a new Anthropic API key and delete the old one** (it was pasted in chat).
- [ ] **Groq:** the key was pasted in chat too. Create a new one at console.groq.com, delete the old one, and replace `GROQ_API_KEY` in `.env.local` and on Vercel.

## 8. Chrome Web Store account ($5)
- [ ] Register as a Chrome Web Store developer (one-time $5 fee).
- [ ] Build the extension for your site: `WXT_APP_URL=https://<vercel url> pnpm --filter @raasta/extension zip`
- [ ] Upload `extension/.output/raastaextension-0.1.0-chrome.zip`, copy the text from `extension/store/listing.md`, add 1 to 3 screenshots (1280×800), choose **Unlisted** and submit.

## 9. Optional keys
- [ ] **JSearch** (`JSEARCH_API_KEY`) and **Adzuna** (`ADZUNA_APP_ID`, `ADZUNA_APP_KEY`): more jobs and salary data.
- [ ] **GitHub** (`GITHUB_TOKEN`, no permissions): raises the GitHub import limit.
- [ ] **Harvester alerts** (`ALERT_TELEGRAM_BOT_TOKEN`, `ALERT_TELEGRAM_CHAT_ID`): a message from your own Telegram bot when a source breaks. Without it, alerts appear on `/admin` under Recent errors.

## 10. The harvester
- [x] Built, free (D-024): 20 job Telegram channels, 5 job-blog feeds, Himalayas, Remote OK and HN "Who is hiring?", plus employer careers pages and the boards it discovers. Groq's free plan reads the posts.
- [ ] After the deploy, open `/admin` → Harvester: check that sources are polled and posts are read. Promote or pause candidates there; switch any source type off with the `harvester_*` flags.

---

## After going live
- [ ] Sign up on the real site with a fresh email and try the whole flow: upload a resume, see jobs, tailor a resume, apply, check the tracker.
- [ ] Open `/admin` and check the AI spend (harvester AI is $0) and the Harvester section.
- [ ] Re-run the speed check against the live site:
  `PERF_URL=https://<vercel url> pnpm tsx --conditions=react-server scripts/perf.ts`

More detail on every step is in `PROGRESS.md` and `DECISIONS.md` (D-023 hosting, D-024 harvester).
