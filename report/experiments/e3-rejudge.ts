/**
 * Re-runs only the blind judge of experiment 3 on the saved resumes, with the complete career data (truthForJudge)
 * and clean text. The first judge run lacked certifications and job locations and flagged real ones as invented;
 * its scores are kept as judgeInitial so the report can show the effect of grounding the judge.
 * Run: pnpm tsx --conditions=react-server report/experiments/e3-rejudge.ts
 */
import { readFileSync } from "node:fs";
import { Budget, experimentDeps, loadEnv, mean, withExperimentUser, writeResults } from "./common";
import { JUDGE_SYSTEM, judgeMessage, judgeSchema, truthForJudge } from "./e3-tailor";

loadEnv();

type Ratings = Omit<import("zod").infer<typeof judgeSchema>["ratings"][number], "version">;
type Row = { pair: string; variant: string; text: string; judge: Ratings | null; judgeInitial?: Ratings | null };
type Summary = { variant: string; judge: Record<string, number>; judgeInitial?: Record<string, number> };

async function main() {
  const { runAI } = await import("@/lib/ai/run");
  const { vaultDraftSchema } = await import("@/lib/vault/draft");
  const { JDS } = await import("../../tests/fixtures/jds");
  const { FIXTURES } = await import("../../tests/fixtures/resumes/truth");

  const file = "report/experiments/results/e3-tailor.json";
  const data = JSON.parse(readFileSync(file, "utf8")) as { budgetSpentUsd: number; summary: Summary[]; rows: Row[]; rejudge?: unknown };
  const pairs = [...new Set(data.rows.map((r) => r.pair))];
  const budget = new Budget(0.5);

  await withExperimentUser(async (userId) => {
    const deps = await experimentDeps("sonnet", "tailor_rejudge_sonnet", budget, userId);
    for (const pair of pairs) {
      const [resume, title] = pair.split(" → ");
      const job = JDS.find((j) => j.resume === resume && j.title === title)!;
      const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === resume)!.truth);
      const rows = data.rows.filter((r) => r.pair === pair).sort(() => Math.random() - 0.5);
      const letters = rows.map((_, i) => String.fromCharCode(65 + i));
      const r = await runAI({ task: "tailor_resume", userId, schema: judgeSchema, request: { system: JUDGE_SYSTEM, messages: [{ role: "user", content: judgeMessage(job, truthForJudge(vault), rows.map((x, i) => ({ letter: letters[i], text: x.text }))) }] } }, deps);
      const byLetter = new Map(r.output.ratings.map((x) => [x.version.replace(/[^A-Z]/gi, "").toUpperCase(), x]));
      rows.forEach((row, i) => {
        if (row.judgeInitial === undefined) row.judgeInitial = row.judge;
        const found = byLetter.get(letters[i]);
        row.judge = found ? { relevance: found.relevance, clarity: found.clarity, contextual_understanding: found.contextual_understanding, completeness: found.completeness, creativity: found.creativity, faithfulness: found.faithfulness, comment: found.comment } : null;
      });
      console.log(`${pair}: re-judged · spent $${budget.spent.toFixed(3)}`);
    }
  });

  const dims = ["relevance", "clarity", "contextual_understanding", "completeness", "creativity", "faithfulness"] as const;
  for (const s of data.summary) {
    const rs = data.rows.filter((r) => r.variant === s.variant);
    s.judgeInitial = Object.fromEntries(dims.map((d) => [d, mean(rs.map((r) => r.judgeInitial?.[d] ?? 0).filter(Boolean))]));
    s.judge = Object.fromEntries(dims.map((d) => [d, mean(rs.map((r) => r.judge?.[d] ?? 0).filter(Boolean))]));
  }
  data.rejudge = { note: "judge re-run with complete career data (certifications, locations) and clean text; first-run scores kept as judgeInitial", spentUsd: budget.spent };
  writeResults("e3-tailor", data);
  console.table(data.summary.map((s) => ({ variant: s.variant, faith_before: s.judgeInitial?.faithfulness.toFixed(2), faith_after: s.judge.faithfulness.toFixed(2), relevance: s.judge.relevance.toFixed(2), clarity: s.judge.clarity.toFixed(2), complete: s.judge.completeness.toFixed(2), creative: s.judge.creativity.toFixed(2) })));
}

void main();
