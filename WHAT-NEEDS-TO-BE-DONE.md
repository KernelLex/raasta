# What needs to be done

All 12 phases of Raasta are built and tested. What's left are **accounts, keys and settings** that only the owner can do. No code changes are needed.

Do them roughly in this order. Tick each box when done.

---

## 1. Domain and Cloudflare deploy (with the secret keys)
- [ ] Buy or choose a domain (for example `raasta.in`).
- [ ] Create a Cloudflare account and add the domain to it.
- [ ] On your computer, run `npx wrangler login`. Or create a Cloudflare API token so CI can deploy for you.
- [ ] Set the secret keys, one by one, with `npx wrangler secret put <NAME>`:
  - `SUPABASE_SECRET_KEY`
  - `ANTHROPIC_API_KEY` (use the **new** key from step 7)
  - `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` (from step 2)
  - `ADMIN_EMAILS` (your email, so you get the admin dashboard)
  - `RESEND_API_KEY` and `EMAIL_FROM` (from step 5)
- [ ] Set `APP_URL=https://<your domain>`.
- [ ] Deploy with `pnpm deploy`. On Windows, turn on Developer Mode first, or deploy from GitHub Actions.
- [ ] Open the site and check that sign-in works.

## 2. Inngest Cloud keys
Inngest runs the background work: reading resumes, tailoring, the nightly job crawl and the daily email.
- [ ] Create an account at inngest.com and create an app.
- [ ] Copy the **Event key** and the **Signing key** into the Cloudflare secrets (step 1).
- [ ] Point the app at `https://<your domain>/api/inngest` and click "Sync".
- [ ] Check that the scheduled jobs appear: crawl (2 am), extraction (4 am), skill demand (5 am), daily email (8 am). All times are IST.

## 3. Supabase email settings
- [ ] Supabase → Authentication → URL Configuration:
  - Site URL: `https://<your domain>`
  - Redirect URLs: add `https://<your domain>/callback`
- [ ] Supabase → Authentication → Email Templates. In **Confirm signup** and **Magic link**, change the link to:
  `{{ .SiteURL }}/callback?token_hash={{ .TokenHash }}&type=email`
  (This makes the link work even if someone opens the email on their phone.)
- [ ] Supabase → Authentication → SMTP: use Resend (step 5) as a custom sender. Without this, Supabase only emails people on your Supabase team.

## 4. Google sign-in
- [ ] In Google Cloud Console, create an **OAuth client** of type Web application.
- [ ] Add this redirect URI: `https://ourxrqurpqpctmkakcsc.supabase.co/auth/v1/callback`
- [ ] Copy the Client ID and Client Secret into Supabase → Authentication → Providers → Google, and turn it on.
- [ ] Set `NEXT_PUBLIC_GOOGLE_SIGNIN=true` and deploy again.

## 5. Resend for emails
Used for the optional daily "new jobs for you" email and for sign-up emails.
- [ ] Create an account at resend.com.
- [ ] Add your domain and add the DNS records it shows you (in Cloudflare).
- [ ] Create an API key and set it as `RESEND_API_KEY`.
- [ ] Set `EMAIL_FROM="Raasta <jobs@<your domain>>"`.
- [ ] Test it: in Raasta, turn on job emails in Settings, then use "Send digests" on the admin dashboard.

## 6. Your name and contact email on the privacy and terms pages
- [ ] Open `app/(marketing)/legal.ts`.
- [ ] Replace `operator` with your name (or your company's name).
- [ ] Replace `contact` with the email address people should write to.
- [ ] Commit, push and deploy again.

## 7. A $10 spending limit in Claude Console, and a new API key
- [ ] Go to console.anthropic.com → Settings → Limits and set a **$10 monthly limit**. The app already stops itself at $10; this is a second safety net.
- [ ] **Create a new API key**, then **delete the old one**. The old key was pasted in chat, so treat it as exposed.
- [ ] Put the new key in `.env.local` (for your computer) and in the Cloudflare secrets (step 1).

## 8. Chrome Web Store account ($5)
The listing text and the zip are ready.
- [ ] Register as a Chrome Web Store developer (one-time $5 fee).
- [ ] Build the extension for your real site:
  `WXT_APP_URL=https://<your domain> pnpm --filter @raasta/extension zip`
- [ ] Upload `extension/.output/raastaextension-0.1.0-chrome.zip`.
- [ ] Copy the store text, permission explanations and privacy answers from `extension/store/listing.md`.
- [ ] Take 1 to 3 screenshots (1280×800) of the side panel next to a Greenhouse application form.
- [ ] Choose **Unlisted** visibility and submit for review.

## 9. Optional job and salary keys
These add more jobs and better salary data. The app works without them.
- [ ] **JSearch:** get an API key (OpenWebNinja or RapidAPI) and set `JSEARCH_API_KEY`.
- [ ] **Adzuna:** create a developer account and set `ADZUNA_APP_ID` and `ADZUNA_APP_KEY`.
- [ ] **GitHub:** create a token with no special permissions and set `GITHUB_TOKEN`. It raises the GitHub import limit from 60 to 5,000 requests an hour.

## 10. The harvester, whenever you want it (Phase 3b)
The harvester finds jobs posted outside company job boards (Telegram channels, career pages, news). It is the only part not built yet.
- [ ] Pick an always-on host (Railway, Fly.io or a small VPS, about $5–20 a month).
- [ ] Get a search API key (Brave Search by default).
- [ ] Then ask for **"Do Phase 3b"**. Its AI costs must fit inside the $10 monthly cap.

---

## After going live
- [ ] Sign up on the real site with a fresh email and try the whole flow: upload a resume, see jobs, tailor a resume, apply, check the tracker.
- [ ] Open `/admin` and check the AI spend.
- [ ] Re-run the speed check against the live site:
  `PERF_URL=https://<your domain> pnpm tsx --conditions=react-server scripts/perf.ts`

More detail on every step is in `PROGRESS.md` (launch checklist) and `DECISIONS.md`.
