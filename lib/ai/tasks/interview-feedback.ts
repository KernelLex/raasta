import { z } from "zod";
import { checkParts, type LetterIssue } from "@/lib/letters/core";
import { buildVaultIndex } from "@/lib/resume/provenance";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";
import { buildIdMap, vaultForPrompt } from "./tailor";

/**
 * interview_feedback (BUILD.md §14/E3 practice mode): feedback on a typed answer (structure, specificity, gaps)
 * plus a better version that uses ONLY the person's real experience (checked against the vault).
 */
export const feedbackSchema = z.object({
  scores: z.object({ structure: z.number().int().min(1).max(5), specificity: z.number().int().min(1).max(5), relevance: z.number().int().min(1).max(5) }),
  went_well: z.array(z.string()).max(3),
  improve: z.array(z.string()).max(4),
  better: z.string(),
  sources: z.array(z.string()).max(4),
});
export type Feedback = Omit<z.infer<typeof feedbackSchema>, "sources"> & { source_ids: string[]; issues: LetterIssue[] };

export const FEEDBACK_SYSTEM = `You coach a job seeker who is practising an interview answer.
- scores (1–5): structure (clear STAR/flow), specificity (concrete actions, numbers they actually have), relevance (answers the question asked).
- went_well: up to 3 short points. improve: up to 4 short, practical points, including any gaps (things the question asked that they missed).
- better: a stronger version of THEIR answer, 90–150 words, first person, using ONLY facts from their ANSWER and their VAULT. Never add numbers, tools or results they don't have. sources = the vault bullet ids you drew on (E1.B2…), [] if none.
Be warm and direct.
${UNTRUSTED_NOTE}`;

export async function runInterviewFeedback(input: { vault: VaultDraft; question: string; answer: string; job: { title: string; company: string } }, userId: string, deps: RunDeps): Promise<{ feedback: Feedback; costUsd: number }> {
  const ids = buildIdMap(input.vault);
  const res = await runAI(
    {
      task: "interview_feedback",
      userId,
      schema: feedbackSchema,
      request: {
        system: `${FEEDBACK_SYSTEM}\n\nVAULT\n${vaultForPrompt(input.vault, ids)}`,
        cacheSystem: true,
        messages: [{ role: "user", content: `ROLE: ${input.job.title} at ${input.job.company}\nQUESTION: ${input.question}\nTHEIR ANSWER:\n${wrapUntrusted(input.answer.slice(0, 4000), "candidate_answer")}` }],
      },
    },
    deps,
  );
  const { sources, ...rest } = res.output;
  // The better version may also use what they wrote in their answer: add it to the facts the check accepts.
  const withAnswer: VaultDraft = { ...input.vault, achievements: [...input.vault.achievements, { text: input.answer.slice(0, 4000), date: "", url: "" }] };
  const issues = checkParts([{ part: "Better answer", text: rest.better }], buildVaultIndex(withAnswer));
  const source_ids = sources.map((r) => ids.toReal.get(r.trim().toUpperCase())).filter((x): x is string => Boolean(x));
  return { feedback: { ...rest, source_ids, issues }, costUsd: res.costUsd };
}
