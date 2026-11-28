import { z } from "zod";
import { checkParts, fitChars, fitWords, LIMITS, wordCount, type LetterIssue, type Tone } from "@/lib/letters/core";
import { resumeToText } from "@/lib/resume/master";
import { buildVaultIndex } from "@/lib/resume/provenance";
import type { ResumeDoc } from "@/lib/resume/schema";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";
import { TONE_GUIDE } from "./cover-letter";

/** cold_email (BUILD.md §14/E1): a subject + ≤ 120 words to a recruiter or hiring manager, vault facts only. */
export const coldEmailSchema = z.object({ subject: z.string(), body: z.string() });
export type ColdEmail = z.infer<typeof coldEmailSchema>;

export const COLD_EMAIL_SYSTEM = `You write a short cold email from a job seeker to a recruiter or hiring manager about one role.
- subject: specific and under 70 characters (e.g. "Backend Developer role: Java + Spring Boot intern").
- body: 70–110 words (hard limit 120). Start with "Hi," (no name; they add it). Say which role, one or two concrete facts from the RESUME, and ask for a short chat or for their consideration. End with "Thanks," on its own line. No signature.
- No clichés, no flattery, no invented facts about the person or the company. Numbers only if the resume has them.
${UNTRUSTED_NOTE}`;

export type OutreachInput = { vault: VaultDraft; resume: ResumeDoc; job: { title: string; company: string; description: string | null; req: unknown }; tone: Tone };

export const outreachPrompt = (input: OutreachInput) =>
  [
    `TONE: ${TONE_GUIDE[input.tone]}`,
    `JOB: ${input.job.title} at ${input.job.company}`,
    wrapUntrusted(`${JSON.stringify(input.job.req ?? {})}\n\n${(input.job.description ?? "").slice(0, 3000)}`, "job_posting"),
    `RESUME:\n${resumeToText(input.resume, { includeContact: false })}`,
  ].join("\n\n");

export async function runColdEmail(input: OutreachInput, userId: string, deps: RunDeps): Promise<{ email: ColdEmail; issues: LetterIssue[]; costUsd: number }> {
  const index = buildVaultIndex(input.vault);
  const base = outreachPrompt(input);
  const run = (messages: { role: "user" | "assistant"; content: string }[]) =>
    runAI({ task: "cold_email", userId, schema: coldEmailSchema, request: { system: COLD_EMAIL_SYSTEM, cacheSystem: true, messages } }, deps);
  const first = await run([{ role: "user", content: base }]);
  let email = first.output;
  let costUsd = first.costUsd;
  let issues = checkParts([{ part: "Email", text: email.body }], index);
  if (issues.length || wordCount(email.body) > LIMITS.emailWords) {
    const fix = await run([
      { role: "user", content: base },
      { role: "assistant", content: JSON.stringify(email) },
      { role: "user", content: `Please fix: ${[wordCount(email.body) > LIMITS.emailWords ? "keep the body under 110 words" : "", ...issues.flatMap((i) => i.reasons)].filter(Boolean).join("; ")}. Only facts from the resume.` },
    ]);
    costUsd += fix.costUsd;
    email = fix.output;
  }
  email = { subject: fitChars(email.subject.replace(/\s+/g, " "), LIMITS.subjectChars), body: fitWords(email.body.split(/\n{2,}/), LIMITS.emailWords).join("\n\n") };
  issues = checkParts([{ part: "Email", text: email.body }], index);
  return { email, issues, costUsd };
}
