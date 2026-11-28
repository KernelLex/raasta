import type { RunDeps } from "../run";
import { draftAnswers, type AnswersInput } from "./application-answers";

/**
 * form_answer (BUILD.md §12.3): answers to custom questions found on an application form, drafted from the
 * vault only. Same prompt, grounding check and sensitive-question refusal as the Application Kit.
 * Haiku for everything (DECISIONS D-016): form_answer_long (Sonnet) stays unused to protect the budget.
 */
export function runFormAnswers(input: AnswersInput, userId: string, deps: RunDeps) {
  return draftAnswers("form_answer", input, userId, deps);
}
