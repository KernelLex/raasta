# What needs to be done

All of Raasta is built, including the job harvester (Phase 3b, free edition). What's left are **accounts, keys and settings** that only the owner can do. The site runs on **Vercel** for now (no domain needed, DECISIONS.md D-023).

Do them roughly in this order. Tick each box when done.

---

## 1. Keys, database and the Vercel deploy
- [x] Live at **https://raasta-silk.vercel.app** (Vercel project `raasta`, account tfthushaar, region Tokyo next to the database).
- [x] Supabase project `vpozexaliiangcgrrlim` (Tokyo): all migrations pushed, the `embed` function deployed with its secret, Site URL and redirect URLs set to the site.
- [x] On Vercel: Supabase URL and keys, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `EMBED_FUNCTION_SECRET`, `APP_URL`, `HARVESTER_USER_AGENT`.
- [x] Claude runs on Haiku only (D-025).
- [x] `ADMIN_EMAILS` set on Vercel (from `.env.local`). To change it, edit the line in `.env.local` and ask Claude to sync it and redeploy.
- [ ] Open the site and check that sign-up and sign-in work.

## 2. Inngest (background work)
Inngest runs resume reading, tailoring, the nightly job crawl, the daily email and the harvester.
- [x] Added through the Vercel integration (2026-11-29). For reference: Vercel → the `raasta` project → Integrations → add **Inngest**. It sets `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` and syncs on every deploy. (Or create an app at inngest.com, copy both keys into Vercel, and point it at `https://raasta-silk.vercel.app/api/inngest`.) Then redeploy.
- [x] `INNGEST_SERVE_HOST` points Inngest at the public address (D-027). If background jobs ever stop (uploads stuck at "Starting…"), run `curl -X PUT https://raasta-silk.vercel.app/api/inngest`.
- [ ] Check that the scheduled jobs appear: harvester every 30 min, crawl (2 am), harvester daily (3:30 am), extraction (4 am), skill demand (5 am), daily email (8 am). All times IST.

## 3. Supabase email settings
- [x] Site URL and redirect URLs (done by Claude through the Supabase API).
- [ ] Email templates can't be changed on the free plan with Supabase's own sender. The default link works (DECISIONS.md D-023). Once custom SMTP is set up (Resend, step 5), change the link in **Confirm signup** and **Magic link** to:
  `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=email`
- [ ] Until custom SMTP: Supabase only emails members of your Supabase organization. To let someone else in, invite them to the organization, or create their account in Supabase → Authentication → Users → Add user, with "Auto Confirm User" ticked.

## 4. Google sign-in
- [ ] In Google Cloud Console, create an **OAuth client** of type Web application.
- [ ] Add this redirect URI: `https://vpozexaliiangcgrrlim.supabase.co/auth/v1/callback`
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
- [ ] **Also pasted in chat on 2026-11-29, so replace each one:**
  - the new Claude key (step 7 again)
  - the Supabase **secret key** (Project Settings → API Keys: create a new secret key, delete the old one, update `SUPABASE_SECRET_KEY` in `.env.local` and on Vercel)
  - the **database password** (Project Settings → Database → Reset password; update `SUPABASE_DB_PASSWORD` in `.env.local`)
  - the Supabase **access token** (supabase.com/dashboard/account/tokens: revoke it once setup is finished; it expires in 7 days anyway).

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
