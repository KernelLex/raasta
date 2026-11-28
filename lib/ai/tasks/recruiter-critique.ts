import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * recruiter_critique (BUILD.md §8.1, §8.5): Grok when enabled, Claude otherwise (D-003).
 * Gets the resume WITHOUT the contact block (PII minimisation, §8.4).
 */
export const critiqueSchema = z.object({
  verdict: z.enum(["shortlist", "maybe", "reject"]),
  reason: z.string(),
  issues: z
    .array(z.object({ target_id: z.string(), severity: z.enum(["high", "medium", "low"]), problem: z.string(), fix: z.string() }))
    .max(8),
});
export type Critique = z.infer<typeof critiqueSchema>;

export const critiqueSystem = (company: string, title: string, country: string) =>
  `You are a strict technical recruiter at ${company} screening for "${title}" in ${country}.
Review the tailored resume against the job requirements. Find: vague or weak bullets, must-haves that are
present in the candidate data but not surfaced, keyword stuffing, tense/date inconsistencies, anything that
looks inflated or implausible, and formatting problems. Do NOT suggest adding experience the candidate doesn't have.
target_id: the bullet id in square brackets (e.g. "b3"), or "summary", "skills" or "general".
Return JSON: verdict (shortlist|maybe|reject), reason (one sentence), issues (worst first, at most 8).
${UNTRUSTED_NOTE}`;

export function runRecruiterCritique(
  input: { resumeText: string; title: string; company: string; country: string; req: Record<string, unknown> | null },
  userId: string,
  deps: RunDeps,
) {
  return runAI(
    {
      task: "recruiter_critique",
      userId,
      schema: critiqueSchema,
      request: {
        system: critiqueSystem(input.company, input.title, input.country),
        messages: [{ role: "user", content: `JOB REQUIREMENTS:\n${wrapUntrusted(JSON.stringify(input.req ?? {}), "job_requirements")}\n\nRESUME:\n${input.resumeText}` }],
      },
    },
    deps,
  );
}
