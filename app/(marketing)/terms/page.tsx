import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";
import { LEGAL } from "../legal";

export const metadata: Metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <Prose title="Terms" updated={LEGAL.updated}>
      <p>By using Raasta you agree to these terms. They&apos;re short on purpose. Raasta is run by {LEGAL.operator}.</p>

      <h2>Your account</h2>
      <ul>
        <li>Keep your sign-in details safe. You&apos;re responsible for what happens in your account.</li>
        <li>Only add information about yourself that is true. Raasta never invents experience for you, and you shouldn&apos;t either.</li>
      </ul>

      <h2>Applying to jobs</h2>
      <ul>
        <li>Raasta prepares your resume and answers, but you always review and submit applications yourself.</li>
        <li>Job listings come from public sources. We mark ones that look risky, but we can&apos;t guarantee any listing. Never pay a fee to get a job.</li>
        <li>Scores and matches are our estimates. Real hiring systems vary.</li>
      </ul>

      <h2>Fair use</h2>
      <p>
        Free accounts have daily and monthly limits on AI features. Don&apos;t misuse the service, try to break it, or use it to
        collect other people&apos;s data.
      </p>

      <h2>The service</h2>
      <p>
        Raasta is provided as it is. We may change or pause features. We&apos;re not liable for hiring decisions made by employers. You
        can stop using Raasta and delete your account at any time.
      </p>

      <h2>Contact</h2>
      <p>{LEGAL.contact}</p>
    </Prose>
  );
}
