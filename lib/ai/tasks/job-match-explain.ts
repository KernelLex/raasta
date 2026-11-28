import { z } from "zod";
import type { MatchBreakdown } from "@/lib/jobs/match";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * job_match_explain (BUILD.md §9.4): a short "why / why not" for one job, generated lazily the first
 * time the user opens it. Based only on the deterministic breakdown, the job and the user's skills.
 */
export const matchExplainSchema = z.object({
  summary: z.string(),
  strengths: z.array(z.string()).max(4),
  gaps: z.array(z.string()).max(4),
});
export type MatchExplain = z.infer<typeof matchExplainSchema>;

export const MATCH_EXPLAIN_SYSTEM = `You explain to a job seeker, in plain friendly English, how well one job fits them.
Use ONLY the facts given: the match breakdown, the job, and their skills/level. Never invent experience.
summary: 1–2 sentences. strengths: up to 4 short points. gaps: up to 4 short, honest points (e.g. "The role asks for Kubernetes, which isn't in your vault").
${UNTRUSTED_NOTE}`;

export function runMatchExplain(
  input: { title: string; company: string; description: string | null; score: number; breakdown: MatchBreakdown; userSkills: string[]; userLevel: string | null },
  userId: string,
  deps: RunDeps,
) {
  const parts = input.breakdown.components.map((c) => `${c.label}: ${c.points}/${Math.round(c.weight * 100)}`).join(", ");
  const content = [
    `Match score: ${input.score}/100 (${parts})`,
    `Skills they have that the job wants: ${input.breakdown.matched_skills.join(", ") || "none detected"}`,
    `Required skills they don't list: ${input.breakdown.missing_must_haves.join(", ") || "none"}`,
    `Nice-to-haves they don't list: ${input.breakdown.missing_nice.join(", ") || "none"}`,
    `Their level: ${input.userLevel ?? "not set"}. Their skills: ${input.userSkills.join(", ") || "none listed"}`,
    `Job: ${input.title} at ${input.company}`,
    wrapUntrusted((input.description ?? "").slice(0, 4000), "job_posting"),
  ].join("\n");
  return runAI(
    { task: "job_match_explain", userId, schema: matchExplainSchema, request: { system: MATCH_EXPLAIN_SYSTEM, cacheSystem: true, messages: [{ role: "user", content }] } },
    deps,
  );
}
