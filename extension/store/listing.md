# Chrome Web Store listing (unlisted)

Everything the store form asks for. Build with the production URL first:
`WXT_APP_URL=https://<your domain> pnpm --filter @raasta/extension zip` → upload `extension/.output/raastaextension-0.1.0-chrome.zip`.

## Store listing
- **Name:** Raasta
- **Summary (max 132 characters):** Fills job applications on Greenhouse, Lever and Ashby with your details and tailored resume. You always click Submit.
- **Category:** Workflow & Planning
- **Language:** English
- **Visibility:** Unlisted (share the link with users from Settings → Chrome extension)

**Description**

Raasta helps students and freshers apply to jobs faster, honestly.

Open a job application on Greenhouse, Lever or Ashby, open the Raasta side panel, and you'll see:
- the job it found in your Raasta account,
- the tailored resume (and cover letter) it will attach,
- your details and your own standard answers, ready to fill, every one editable,
- optional drafted answers for open questions, written only from your Career Vault.

Click "Fill the form". Then check the page and click Submit yourself. Raasta never submits anything.

What Raasta never does:
- It never runs on LinkedIn, Indeed, Naukri or Glassdoor.
- It never answers diversity, disability, veteran or legal questions, and never ticks consent boxes.
- It never clicks Submit.

When you submit, Raasta notices the confirmation page and logs the application in your tracker, with the exact resume you sent.

You need a Raasta account. Connect the extension with a token from Raasta → Settings → Chrome extension.

## Screenshots (1280×800)
Take these from real use on a Greenhouse application page: (1) side panel next to the form before filling, (2) after "Fill the form" with the summary line, (3) the popup. The e2e test can also save side panel and popup screenshots (`E2E_SCREENSHOT_DIR=... npx playwright test tests/e2e/extension.spec.ts`).

## Privacy practices
- **Single purpose:** Fill job application forms on Greenhouse, Lever and Ashby with the user's own Raasta profile and resume, and log applications they submit.
- **Permission justifications:**
  - `storage`: keeps the user's Raasta extension token, and per-tab state (which job and resume belong to the tab).
  - `sidePanel`: shows the fields, answers and the Fill button next to the application form.
  - `tabs`: finds the active application tab to read and fill, and notices when its page changes (confirmation page).
  - Host access to `*.greenhouse.io`, `jobs.lever.co`, `jobs.eu.lever.co`, `jobs.ashbyhq.com`: reads the application form and fills it when the user clicks Fill.
  - Host access to the Raasta app: talks to the user's own Raasta account.
- **Remote code:** No. All code ships in the package.
- **Data use disclosures:**
  - Personally identifiable information: yes (name, email, phone from the user's own Raasta profile, used to fill forms the user opens).
  - Website content: yes (the job description on the application page, sent to the user's Raasta account to find the job).
  - Not sold, not used for anything unrelated to filling applications, not used for credit or lending.
- **Privacy policy URL:** `https://<your domain>/privacy`
