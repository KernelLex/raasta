import { z } from "zod";
import { checkParts, fitWords, LIMITS, wordCount, type LetterIssue, type Tone } from "@/lib/letters/core";
import { resumeToText } from "@/lib/resume/master";
import { buildVaultIndex } from "@/lib/resume/provenance";
import type { ResumeDoc } from "@/lib/resume/schema";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * cover_letter (BUILD.md §14/E1): ≤ 250 words, 3 short paragraphs, no clichés, nothing beyond the vault.
 * Checked with the resume's number/technology rules; one fix round if anything fails, then trimmed to the limit.
 */
export const coverLetterSchema = z.object({ greeting: z.string(), paragraphs: z.array(z.string()).min(2).max(4), sign_off: z.string() });
export type CoverLetterOut = z.infer<typeof coverLetterSchema>;

export const TONE_GUIDE: Record<Tone, string> = {
  warm: "warm and personable, still professional",
  formal: "formal and polished, no contractions",
  direct: "direct and concise: short sentences, results first",
};

export const COVER_LETTER_SYSTEM = `You write a cover letter for a job seeker, using ONLY facts from their RESUME (and the job details).
- Exactly 3 short paragraphs, 170–220 words in total (hard limit 250). Paragraph 1: the role and one specific reason it fits them. Paragraph 2: one or two concrete things they did, with numbers ONLY if the resume has them. Paragraph 3: a short, confident close.
- Greeting: "Dear Hiring Team," unless a hiring manager is named in the job details. Sign-off: "Sincerely," / "Best regards," / "Thanks," to suit the tone.
- No clichés ("passionate", "hardworking", "team player", "dream company", "I am writing to apply", "perfect fit"). Plain English, first person.
- Never invent experience, tools, numbers, employers or facts about the company. If the job details say little about the company, write about the role instead.
- Do not include the person's name, email or phone (they are added separately).
${UNTRUSTED_NOTE}`;

export type CoverLetterInput = {
  vault: VaultDraft;
  resume: ResumeDoc;
  job: { title: string; company: string; description: string | null; req: unknown };
  tone: Tone;
  intel?: string | null;
};

function prompt(input: CoverLetterInput) {
  const resume = resumeToText(input.resume, { includeContact: false });
  const job = `${JSON.stringify(input.job.req ?? {})}\n\n${(input.job.description ?? "").slice(0, 5000)}`;
  return [
    `TONE: ${TONE_GUIDE[input.tone]}`,
    `JOB: ${input.job.title} at ${input.job.company}`,
    wrapUntrusted(job, "job_posting"),
    input.intel ? `COMPANY NOTES:\n${wrapUntrusted(input.intel.slice(0, 3000), "company_intel")}` : "",
    `RESUME:\n${resume}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const parts = (o: CoverLetterOut) => o.paragraphs.map((text, i) => ({ part: `Paragraph ${i + 1}`, text }));

export async function runCoverLetter(input: CoverLetterInput, userId: string, deps: RunDeps): Promise<{ letter: CoverLetterOut; issues: LetterIssue[]; costUsd: number }> {
  const index = buildVaultIndex(input.vault);
  const base = prompt(input);
  const first = await runAI({ task: "cover_letter", userId, schema: coverLetterSchema, request: { system: COVER_LETTER_SYSTEM, cacheSystem: true, messages: [{ role: "user", content: base }] } }, deps);
  let letter = first.output;
  let costUsd = first.costUsd;
  let issues = checkParts(parts(letter), index);
  const words = wordCount(letter.paragraphs.join(" "));

  if (issues.length || words > LIMITS.coverWords) {
    const feedback = [
      words > LIMITS.coverWords ? `It has ${words} words; keep it under 220.` : "",
      ...issues.map((i) => `${i.part}: ${i.reasons.join("; ")}. Remove or reword so it only uses facts from the resume.`),
    ].filter(Boolean);
    const fix = await runAI(
      {
        task: "cover_letter",
        userId,
        schema: coverLetterSchema,
        request: {
          system: COVER_LETTER_SYSTEM,
          cacheSystem: true,
          messages: [
            { role: "user", content: base },
            { role: "assistant", content: JSON.stringify(letter) },
            { role: "user", content: `Please fix this letter:\n${feedback.join("\n")}\nReturn the whole letter again.` },
          ],
        },
      },
      deps,
    );
    costUsd += fix.costUsd;
    letter = fix.output;
    issues = checkParts(parts(letter), index);
  }
  letter = { ...letter, paragraphs: fitWords(letter.paragraphs, LIMITS.coverWords) };
  return { letter, issues: checkParts(parts(letter), index), costUsd };
}
