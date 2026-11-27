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
        <li>What you do in the app: saved jobs, applications you track, resumes you generate.</li>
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
        <li>Cloudflare: hosting the website.</li>
        <li>Anthropic (Claude): reading resumes, writing and checking tailored resumes and answers.</li>
        <li>xAI (Grok), if enabled: web research and resume critique. Your contact details are removed before anything is sent.</li>
        <li>Inngest: running background tasks.</li>
      </ul>
      <p>
        We send these services only what each task needs. We never put your name, email or phone number into web or social-media
        searches.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can edit anything in your Career Vault at any time.</li>
        <li>You can ask us to export your data or delete your account at any time. Deleting removes your data and files. One-click export and delete in Settings are on the way.</li>
        <li>Questions or requests: {LEGAL.contact}.</li>
      </ul>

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
