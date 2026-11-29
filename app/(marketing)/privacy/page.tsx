import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";
import { LEGAL } from "../legal";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <Prose title="Privacy" updated={LEGAL.updated}>
      <p>
        Raasta helps you find jobs and write resumes for them. This page explains what we collect, why, who processes it, and how
        you can export or delete it. Raasta is run by {LEGAL.operator}.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your account: name, email, and how you sign in (email and password, or Google).</li>
        <li>Your career details: resumes you upload and what you add to your Career Vault (experience, projects, education, skills, links).</li>
        <li>Your preferences: locations, roles, expected pay and similar choices you make.</li>
        <li>What you do in the app: saved jobs, applications you track, resumes, cover letters and interview prep you generate.</li>
        <li>If you import from GitHub: the public repositories you choose (their description, languages and README).</li>
        <li>If you use the Chrome extension: a hashed token (we can&apos;t read it back) and when it was last used. The extension reads only the application page you have open on Greenhouse, Lever or Ashby, and only when you ask. It never runs on LinkedIn, Indeed, Naukri or Glassdoor, and it never submits a form.</li>
        <li>Usage records for AI features: counts and cost only. We don&apos;t store the prompts or the replies in our logs.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        Only to run Raasta for you: matching jobs, scoring and tailoring your resume, and filling application forms when you ask. We
        don&apos;t sell your data and we don&apos;t show you ads.
      </p>

      <h2>Who processes it</h2>
      <ul>
        <li>Supabase: database, file storage and sign-in.</li>
        <li>{LEGAL.host}: hosting the website.</li>
        <li>Anthropic (Claude): reading resumes, writing and checking tailored resumes and answers.</li>
        <li>xAI (Grok), if enabled: web research and resume critique. Your contact details are removed before anything is sent.</li>
        <li>Inngest: running background tasks.</li>
        <li>Resend: sending the daily job email, only if you turn it on.</li>
        <li>GitHub: reading public repositories you choose to import.</li>
      </ul>
      <p>
        We send these services only what each task needs. We never put your name, email or phone number into web or social-media
        searches.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can edit anything in your Career Vault at any time.</li>
        <li>Export: Settings → Your data → Export gives you a zip of your vault, resumes, applications, letters and files.</li>
        <li>Delete: Settings → Your data → Delete my account removes your account, data and files for good. AI usage records keep only counts and cost, with nothing that identifies you.</li>
        <li>Job emails are off unless you turn them on, and every email has a one-click unsubscribe.</li>
        <li>Questions or requests: {LEGAL.contact}.</li>
      </ul>

      <h2>Research and company information</h2>
      <p>
        Company briefs, salary data and market trends come from public web pages and are shared between users. They never contain
        anything about you. Every fact links to its source.
      </p>

      <h2>Errors and security</h2>
      <p>
        When something breaks on our side we record the page, the time and the error message (with emails and phone numbers removed),
        never what you typed or uploaded. Your files are private and only ever reach you through short-lived links.
      </p>

      <h2>Cookies</h2>
      <p>We use cookies only to keep you signed in and to remember your theme. No tracking or advertising cookies.</p>

      <h2>Where this applies</h2>
      <p>
        Raasta is built in India and follows the Digital Personal Data Protection Act, 2023. If we change this page in a way that
        matters, we&apos;ll tell you in the app.
      </p>
    </Prose>
  );
}
