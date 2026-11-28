import { z } from "zod";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * resume_score_rubric (BUILD.md §11.1): the 15-point LLM part of the Resume Score.
 * Fixed criteria, integer 0–5 scores. Gets no contact details (not needed).
 */
const dimension = z.object({ score: z.number().int().min(0).max(5), reason: z.string() });

export const rubricSchema = z.object({
  specificity: dimension,
  achievement: dimension,
  voice: dimension,
  fixes: z.array(z.object({ ref: z.string(), issue: z.string(), fix: z.string() })).max(6),
});

export const RUBRIC_SYSTEM = `You grade the writing of a resume with a FIXED rubric. Be consistent: the same text must always get the same scores.

Score each dimension as an integer 0–5:
specificity — 5: every point names concrete tools, scope or results. 3: about half are concrete. 0: all vague ("worked on various tasks").
achievement — 5: points describe outcomes and impact. 3: a mix of outcomes and duties. 0: only duties ("responsible for…").
voice — 5: no first person, no clichés ("passionate", "hardworking", "go-getter", "team player"), consistent tense. Deduct 1 per distinct problem type.

Then list up to 6 fixes, worst first. Each fix: ref = the point's id as given (e.g. "E1.2"), issue = the problem in a few words, fix = one short instruction in plain English.
Rules for fixes: never tell the person to add experience, tools or numbers they may not have. Say "if you have one" when suggesting a number.
Reasons: one short sentence each.`;

/** Turns the vault into the compact text the rubric reads: headline, summary, points with ids. */
export function rubricInput(d: VaultDraft): string {
  const lines: string[] = [];
  if (d.basics.headline) lines.push(`HEADLINE: ${d.basics.headline}`);
  if (d.basics.summary) lines.push(`SUMMARY: ${d.basics.summary}`);
  d.experiences.forEach((e, i) => {
    lines.push(`\nROLE E${i + 1}: ${e.title} at ${e.company}${e.is_current ? " (current)" : ""}`);
    e.bullets.forEach((b, j) => lines.push(`  E${i + 1}.${j + 1}: ${b.text}`));
  });
  d.projects.forEach((p, i) => {
    lines.push(`\nPROJECT P${i + 1}: ${p.name}`);
    p.bullets.forEach((b, j) => lines.push(`  P${i + 1}.${j + 1}: ${b.text}`));
  });
  return lines.join("\n");
}

export function runResumeScoreRubric(d: VaultDraft, userId: string | null, deps: RunDeps) {
  return runAI(
    {
      task: "resume_score_rubric",
      userId,
      schema: rubricSchema,
      request: { system: RUBRIC_SYSTEM, cacheSystem: true, messages: [{ role: "user", content: rubricInput(d) }] },
    },
    deps,
  );
}
