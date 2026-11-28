import { z } from "zod";
import { explanationNumbersOk, fallbackExplanation, formatPay, type SalaryResult } from "@/lib/salary/core";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * salary_explain (BUILD.md §14/E2): 3–4 plain sentences about the computed range. It may only use the numbers
 * we give it; any other number means the deterministic sentence is used instead.
 */
export const salaryExplainSchema = z.object({ text: z.string() });

export const SALARY_EXPLAIN_SYSTEM = `You explain a salary range to a job seeker in 3–4 short, plain sentences.
Use ONLY the figures given (copy them exactly as written). Say what the typical range is, what the median is, how much data it rests on and how sure it is, and one practical tip for using it in a negotiation. No other numbers, no percentages you work out yourself.`;

export function salaryFacts(r: Pick<SalaryResult, "role" | "city" | "country" | "seniority" | "stats" | "confidence">) {
  const s = r.stats!;
  const kinds = Object.entries(s.byKind)
    .map(([k, n]) => `${n} ${k === "posted" ? "posted on real job listings" : k === "web" ? "from salary websites (web-sourced)" : `from ${k}`}`)
    .join(", ");
  return [
    `Role: ${r.role}${r.seniority ? ` (${r.seniority} level)` : ""}`,
    `Place: ${r.city || r.country}`,
    `Typical range (25th–75th percentile): ${formatPay(s.p25, s.currency)} to ${formatPay(s.p75, s.currency)}`,
    `Median: ${formatPay(s.median, s.currency)}`,
    `Based on ${s.n} salaries: ${kinds}`,
    `Confidence: ${r.confidence}`,
  ];
}

export async function runSalaryExplain(r: Pick<SalaryResult, "role" | "city" | "country" | "seniority" | "stats" | "confidence">, userId: string | null, deps: RunDeps) {
  if (!r.stats) return { text: fallbackExplanation(r), costUsd: 0 };
  const facts = salaryFacts(r);
  const res = await runAI({ task: "salary_explain", userId, schema: salaryExplainSchema, request: { system: SALARY_EXPLAIN_SYSTEM, messages: [{ role: "user", content: facts.join("\n") }] } }, deps);
  const text = res.output.text.trim();
  return { text: explanationNumbersOk(text, facts) ? text : fallbackExplanation(r), costUsd: res.costUsd };
}
