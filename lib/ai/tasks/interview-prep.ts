import { z } from "zod";
import { checkParts, type LetterIssue } from "@/lib/letters/core";
import { buildVaultIndex } from "@/lib/resume/provenance";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";
import type { IntelFact } from "./company-intel";
import { buildIdMap, vaultForPrompt } from "./tailor";

/**
 * interview_prep (BUILD.md §14/E3): likely rounds, 15–25 questions (technical from the JD's must-haves,
 * behavioural, company-specific from cited intel), topics to revise, and STAR stories drafted ONLY from the
 * user's vault bullets, each citing its bullet ids. Ungrounded stories and company questions are dropped.
 */
export const prepSchema = z.object({
  rounds: z.array(z.object({ name: z.string(), what: z.string() })).max(6),
  questions: z.array(z.object({ category: z.enum(["technical", "behavioral", "company"]), question: z.string(), why: z.string(), based_on: z.array(z.string()).max(3) })).max(25),
  topics: z.array(z.object({ topic: z.string(), requirement: z.string() })).max(10),
  stories: z
    .array(z.object({ title: z.string(), fits: z.string(), situation: z.string(), task: z.string(), action: z.string(), result: z.string(), sources: z.array(z.string()).max(4) }))
    .max(5),
});
export type PrepRaw = z.infer<typeof prepSchema>;

export type PrepStory = Omit<PrepRaw["stories"][number], "sources"> & { source_ids: string[]; sources: { id: string; text: string }[]; issues: LetterIssue[] };
export type PrepQuestion = Omit<PrepRaw["questions"][number], "based_on"> & { citations: string[] };
export type InterviewPrep = { rounds: PrepRaw["rounds"]; questions: PrepQuestion[]; topics: PrepRaw["topics"]; stories: PrepStory[] };

export const PREP_SYSTEM = `You prepare a job seeker for interviews for one job.
- rounds: the likely interview rounds for this role and company (use INTEL if it describes the process; otherwise typical rounds for the role), with one line on what each tests.
- questions: 15–25 in total.
  - technical: from the job's must-have requirements. why = the requirement it tests.
  - behavioral: common ones for this level. why = what the interviewer is looking for.
  - company: only from the INTEL facts; based_on = the fact ids (F1, F2…). If there is no INTEL, return no company questions.
  For technical and behavioral questions based_on = [].
- topics: up to 10 things to revise, each mapped to a requirement from the job.
- stories: 3–5 STAR stories built ONLY from the candidate's VAULT bullets. sources = the bullet ids you used (E1.B2, P1.B1…). Use only what those bullets say: no new numbers, tools or outcomes. fits = which questions this story answers. Keep each part to one or two sentences, first person.
${UNTRUSTED_NOTE}`;

export function prepInput(vault: VaultDraft, job: { title: string; company: string; description: string | null; req: unknown }, intel: IntelFact[]) {
  const ids = buildIdMap(vault);
  const jobText = `${JSON.stringify(job.req ?? {})}\n\n${(job.description ?? "").slice(0, 6000)}`;
  const facts = intel.map((f, i) => `F${i + 1} [${f.section}] ${f.text}`).join("\n");
  return {
    ids,
    system: `${PREP_SYSTEM}\n\nVAULT\n${vaultForPrompt(vault, ids)}`,
    user: [`JOB: ${job.title} at ${job.company}`, wrapUntrusted(jobText, "job_posting"), intel.length ? `INTEL\n${wrapUntrusted(facts, "company_intel")}` : "INTEL: none"].join("\n\n"),
  };
}

/** Maps story bullet refs back to real ids; drops stories with no real source and company questions with no real fact. */
export function groundPrep(raw: PrepRaw, vault: VaultDraft, ids: ReturnType<typeof buildIdMap>, intel: IntelFact[]): InterviewPrep {
  const bullets = new Map([...vault.experiences, ...vault.projects].flatMap((x) => x.bullets).filter((b) => b.id).map((b) => [b.id!, b.text]));
  const index = buildVaultIndex(vault);
  const stories = raw.stories.flatMap(({ sources, ...s }) => {
    const source_ids = [...new Set(sources.map((ref) => ids.toReal.get(ref.trim().toUpperCase())).filter((id): id is string => Boolean(id && bullets.has(id))))];
    if (!source_ids.length) return [];
    const issues = checkParts([{ part: "Story", text: [s.situation, s.task, s.action, s.result].join(" ") }], index);
    return [{ ...s, source_ids, sources: source_ids.map((id) => ({ id, text: bullets.get(id)! })), issues }];
  });
  const questions = raw.questions.flatMap(({ based_on, ...q }) => {
    if (q.category !== "company") return [{ ...q, citations: [] }];
    const facts = based_on.map((ref) => intel[Number(ref.replace(/^F/i, "")) - 1]).filter(Boolean);
    return facts.length ? [{ ...q, citations: [...new Set(facts.flatMap((f) => f.urls))] }] : [];
  });
  return { rounds: raw.rounds, questions, topics: raw.topics, stories };
}

export async function runInterviewPrep(input: { vault: VaultDraft; job: { title: string; company: string; description: string | null; req: unknown }; intel: IntelFact[] }, userId: string, deps: RunDeps) {
  const p = prepInput(input.vault, input.job, input.intel);
  const res = await runAI({ task: "interview_prep", userId, schema: prepSchema, request: { system: p.system, cacheSystem: true, messages: [{ role: "user", content: p.user }] } }, deps);
  return { prep: groundPrep(res.output, input.vault, p.ids, input.intel), costUsd: res.costUsd };
}
