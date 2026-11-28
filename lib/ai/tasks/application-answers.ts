import { z } from "zod";
import { isSensitiveQuestion } from "@/lib/applications/questions";
import { buildVaultIndex, checkSummary } from "@/lib/resume/provenance";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";
import { buildIdMap, vaultForPrompt } from "./tailor";

/**
 * application_answers (BUILD.md §12.1): drafts answers to open application questions from the vault only.
 * Sensitive questions (EEO, demographic, disability, veteran, legal) are refused before any AI call.
 */
export const answersSchema = z.object({ answers: z.array(z.object({ question: z.string(), answer: z.string() })) });

export type DraftedAnswer = { question: string; answer: string; status: "ok" | "check"; reasons: string[] };

export class SensitiveQuestionError extends Error {
  constructor() {
    super("Sensitive questions are never answered by AI");
    this.name = "SensitiveQuestionError";
  }
}

export const ANSWERS_SYSTEM = `You draft answers to job application questions for a job seeker, using ONLY the facts in VAULT and the job details.
- 60–120 words each, first person, warm and specific, plain English. No clichés ("passionate", "hardworking", "dream company").
- Mention only experience, projects, tools and numbers that appear in VAULT. Never invent facts about the person or the company.
- If the job details don't say much about the company, talk about the role and the person's fit instead of making things up.
${UNTRUSTED_NOTE}`;

export type AnswersInput = { vault: VaultDraft; job: { title: string; company: string; description: string | null; req: unknown }; questions: string[] };

export function runApplicationAnswers(input: AnswersInput, userId: string, deps: RunDeps) {
  return draftAnswers("application_answers", input, userId, deps);
}

/** Shared by the Application Kit (application_answers) and the extension (form_answer). */
export async function draftAnswers(task: "application_answers" | "form_answer", input: AnswersInput, userId: string, deps: RunDeps): Promise<{ answers: DraftedAnswer[]; costUsd: number }> {
  if (input.questions.some(isSensitiveQuestion)) throw new SensitiveQuestionError();
  const vaultText = vaultForPrompt(input.vault, buildIdMap(input.vault)).replace(/\b[EP]\d+(\.B\d+)?:?\s?/g, "");
  const res = await runAI(
    {
      task,
      userId,
      schema: answersSchema,
      request: {
        system: `${ANSWERS_SYSTEM}\n\nVAULT\n${vaultText}`,
        cacheSystem: true,
        messages: [
          {
            role: "user",
            content: `JOB: ${input.job.title} at ${input.job.company}\n${wrapUntrusted(`${JSON.stringify(input.job.req ?? {})}\n\n${(input.job.description ?? "").slice(0, 4000)}`, "job_posting")}\n\nQUESTIONS:\n${input.questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`,
          },
        ],
      },
    },
    deps,
  );
  // Same grounding check as resume summaries: numbers and technologies must exist in the vault.
  const index = buildVaultIndex(input.vault);
  const answers = input.questions.map((q, i) => {
    const a = res.output.answers[i]?.answer ?? "";
    const check = checkSummary(a.replace(/\b(I|my|me)\b/g, "they"), index);
    return { question: q, answer: a, status: check.status === "ok" ? ("ok" as const) : ("check" as const), reasons: check.reasons };
  });
  return { answers, costUsd: res.costUsd };
}
