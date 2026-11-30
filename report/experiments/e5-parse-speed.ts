/**
 * Experiment 5: resume-parsing speed. A real resume took 49 s on the live site (one invalid-JSON reply, then a retry).
 * Compares the production setup with lower effort and with the API's strict JSON mode, on the 5 synthetic resumes:
 *   A prompt-JSON mode, effort medium (production)   B prompt-JSON mode, effort low   C strict JSON mode, effort low
 * Run: pnpm tsx --conditions=react-server report/experiments/e5-parse-speed.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Budget, experimentDeps, loadEnv, mean, withExperimentUser, writeResults } from "./common";
import type { ModelRoute } from "@/lib/ai/types";

loadEnv();

const VARIANTS: { name: string; override: Partial<ModelRoute> }[] = [
  { name: "A_prompt_json_effort_medium", override: {} },
  { name: "B_prompt_json_effort_low", override: { effort: "low" } },
  { name: "C_strict_json_effort_low", override: { effort: "low", structured: undefined } },
];

async function main() {
  const { runAI } = await import("@/lib/ai/run");
  const { parsedResumeSchema } = await import("@/lib/ai/tasks/parse-resume");
  const { buildParseability, draftFromParsed, unknownSkills } = await import("@/lib/resume/parse");
  const { extractResumeText } = await import("@/lib/resume/extract");
  const { PARSE_RESUME_SYSTEM } = await import("@/lib/ai/tasks/parse-resume");
  const { FIXTURES } = await import("../../tests/fixtures/resumes/truth");
  const { grade } = await import("../../tests/evals/parse-grade");

  const budget = new Budget(1);
  const rows = await withExperimentUser(async (userId) => {
    const out = [];
    for (const v of VARIANTS) {
      // Count every attempt (runAI retries an invalid reply once in prompt mode).
      const attempts: { ok: boolean; error?: string; latencyMs: number; outputTokens: number }[] = [];
      const deps = await experimentDeps("haiku", `parse_speed_${v.name}`, budget, userId, v.override);
      const record = deps.recordUsage;
      deps.recordUsage = async (row) => {
        attempts.push({ ok: row.ok, error: row.error, latencyMs: row.latencyMs, outputTokens: row.usage.outputTokens });
        await record(row);
      };
      for (const f of FIXTURES.filter((x) => x.kind === "pdf")) {
        const bytes = new Uint8Array(readFileSync(path.resolve("tests/fixtures/resumes", f.file)));
        const extracted = await extractResumeText(bytes, f.kind);
        const before = attempts.length;
        const started = Date.now();
        try {
          const r = await runAI({ task: "parse_resume", userId, schema: parsedResumeSchema, request: { system: PARSE_RESUME_SYSTEM, documents: [{ mediaType: "application/pdf", base64: Buffer.from(bytes).toString("base64"), title: "Resume" }], messages: [{ role: "user", content: "Extract this resume into the schema." }] } }, deps);
          const got = draftFromParsed(r.output, new Map(unknownSkills(r.output).map((s) => [s, s])));
          const g = grade(f, { parsed: r.output, extracted, parseability: buildParseability(r.output.parseability, extracted, bytes.byteLength), costUsd: r.costUsd }, got);
          out.push({ variant: v.name, fixture: f.name, ok: true, wallMs: Date.now() - started, attempts: attempts.length - before, invalidReplies: attempts.slice(before).filter((a) => !a.ok).length, outputTokens: attempts.slice(before).reduce((s, a) => s + a.outputTokens, 0), checks: g.checks, failures: g.failures.length, invented: g.invented.length });
        } catch (err) {
          out.push({ variant: v.name, fixture: f.name, ok: false, error: String(err).slice(0, 300), wallMs: Date.now() - started, attempts: attempts.length - before });
        }
      }
      console.log(`${v.name}: done · spent $${budget.spent.toFixed(3)}`);
    }
    return out;
  });

  const summary = VARIANTS.map((v) => {
    const rs = rows.filter((r) => r.variant === v.name);
    const ok = rs.filter((r): r is Extract<typeof r, { checks: number }> => r.ok && "checks" in r);
    return {
      variant: v.name, resumes: rs.length, errors: rs.length - ok.length,
      meanSeconds: mean(ok.map((r) => r.wallMs)) / 1000, maxSeconds: Math.max(0, ...ok.map((r) => r.wallMs)) / 1000,
      meanOutputTokens: mean(ok.map((r) => r.outputTokens)), invalidReplies: ok.reduce((s, r) => s + r.invalidReplies, 0),
      fieldAccuracy: ok.length ? 1 - ok.reduce((s, r) => s + r.failures + r.invented, 0) / ok.reduce((s, r) => s + r.checks, 0) : 0,
      firstError: rs.find((r) => !r.ok && "error" in r)?.["error" as keyof (typeof rs)[number]] ?? null,
    };
  });
  writeResults("e5-parse-speed", { budgetSpentUsd: budget.spent, summary, rows });
  console.table(summary.map((s) => ({ variant: s.variant, sec: s.meanSeconds.toFixed(1), max: s.maxSeconds.toFixed(1), outTok: Math.round(s.meanOutputTokens), invalid: s.invalidReplies, acc: (s.fieldAccuracy * 100).toFixed(1) + "%", err: s.errors })));
  if (summary.some((s) => s.firstError)) console.log(summary.filter((s) => s.firstError).map((s) => `${s.variant}: ${s.firstError}`).join("\n"));
}

void main();
