import { z } from "zod";
import { SCAM_REASONS, type ScamFlag } from "@/lib/harvester/scam";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import type { AIRequest } from "../types";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * scam_judge (BUILD.md §9A.5 "final label"): only for posts the rules find borderline. Groq free plan (D-024).
 * Reasons are codes from a fixed list, shown to users as fixed phrases, so nothing from the post (names, numbers)
 * can end up in them.
 */
const REASON_CODES = Object.keys(SCAM_REASONS) as [ScamFlag, ...ScamFlag[]];

export const scamJudgeSchema = z.object({
  label: z.enum(["likely_scam", "suspicious", "legit"]),
  reasons: z.array(z.enum(REASON_CODES)).max(5),
});
export type ScamJudge = z.infer<typeof scamJudgeSchema>;

export const SCAM_JUDGE_SYSTEM = `You judge whether a job post found on a public channel is a recruitment scam.
Scam signs: fees or deposits, task/like-and-earn/investment work, asking for ID, bank details or OTPs, guaranteed jobs
or no interview, personal email or chat-only contact for a big company, unrealistic pay, an unnamed company.
Legitimate signs: a named employer, a normal hiring process, an apply link on the employer's site or job board.
label: "likely_scam" when scam signs are clear, "suspicious" when unsure, "legit" when it reads like a real job.
reasons: the matching codes from the schema (empty for legit). Rule findings are given; you may disagree.
${UNTRUSTED_NOTE}`;

export function scamJudgeRequest(input: { text: string; company: string; role: string; flags: ScamFlag[]; employerLink: boolean }): AIRequest {
  return {
    system: SCAM_JUDGE_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Company: ${input.company || "(not named)"}\nRole: ${input.role}\nApply link on the employer's own site: ${input.employerLink ? "yes" : "no"}\nRule findings: ${input.flags.join(", ") || "none"}\n\n${wrapUntrusted(input.text.slice(0, 2_000), "job_post")}`,
      },
    ],
  };
}

export function runScamJudge(input: Parameters<typeof scamJudgeRequest>[0], deps: RunDeps) {
  return runAI({ task: "scam_judge", userId: null, schema: scamJudgeSchema, request: scamJudgeRequest(input) }, deps);
}
