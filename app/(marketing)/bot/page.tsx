import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";
import { LEGAL } from "../legal";

export const metadata: Metadata = { title: "RaastaBot" };

/** Linked from the harvester's user agent (HARVESTER_USER_AGENT): what RaastaBot reads and how it behaves (BUILD.md §9A.9). */
export default function BotPage() {
  return (
    <Prose title="RaastaBot" updated={LEGAL.updated}>
      <p>
        RaastaBot collects public job postings so people using Raasta can find jobs in one place. It identifies itself as
        <code> RaastaBot/1.0</code> with a link to this page.
      </p>

      <h2>What it reads</h2>
      <ul>
        <li>Public job boards&apos; own job APIs (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee).</li>
        <li>The public web preview of open Telegram channels that post jobs, and the RSS feeds of job blogs.</li>
        <li>Employer careers pages, for their schema.org JobPosting data.</li>
        <li>Job APIs that allow it, following their terms, with a credit and a link back.</li>
      </ul>

      <h2>How it behaves</h2>
      <ul>
        <li>Public, logged-out pages only. No accounts, no logins, and no way around a CAPTCHA or bot check: if a site blocks it, it stops.</li>
        <li>It follows robots.txt for careers pages and blogs, sends at most two requests at a time to a site with a pause between them, and polls quiet sources less often.</li>
        <li>It never reads LinkedIn, Indeed, Naukri or Glassdoor.</li>
        <li>Phone numbers and email addresses in posts are not shown to users.</li>
      </ul>

      <h2>Opting out</h2>
      <p>
        Add <code>User-agent: RaastaBot</code> with <code>Disallow: /</code> to your robots.txt, or write to {LEGAL.contact}.
      </p>
    </Prose>
  );
}
