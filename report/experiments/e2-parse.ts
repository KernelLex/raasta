/**
 * Experiment 2: resume parsing against ground truth (tests/fixtures/resumes/truth.ts, synthetic people).
 * Compares a basic prompt with the refined production prompt, multimodal input (the PDF itself) with text-only input
 * (the PDF's extracted text), and Haiku with Sonnet (one-off). Graded by tests/evals/parse-grade.ts.
 * Run: pnpm tsx --conditions=react-server report/experiments/e2-parse.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Budget, experimentDeps, loadEnv, mean, withExperimentUser, writeResults, type ModelKey } from "./common";

loadEnv();

type Variant = "P1_basic_multimodal" | "P2_refined_multimodal" | "P3_refined_text_only" | "P1_basic_text" | "P2_refined_text";

async function main() {
  const { runAI } = await import("@/lib/ai/run");
  const { PARSE_RESUME_SYSTEM, parsedResumeSchema } = await import("@/lib/ai/tasks/parse-resume");
  const { wrapUntrusted } = await import("@/lib/ai/untrusted");
  const { buildParseability, draftFromParsed, unknownSkills } = await import("@/lib/resume/parse");
  const { extractResumeText } = await import("@/lib/resume/extract");
  const { normalizeUnknownSkills } = await import("@/lib/skills/normalize");
  const { FIXTURES } = await import("../../tests/fixtures/resumes/truth");
  const { grade } = await import("../../tests/evals/parse-grade");

  const BASIC_SYSTEM = "Extract the candidate's resume into the JSON schema.";
  const textMessage = (text: string) =>
    `Extract this resume (converted from a document, so layout is lost; judge layout flags only from what the text shows).\n\n${wrapUntrusted(text, "resume")}`;

  const plan: { variant: Variant; model: ModelKey; repeat: number }[] = [
    { variant: "P1_basic_multimodal", model: "haiku", repeat: 1 },
    { variant: "P2_refined_multimodal", model: "haiku", repeat: 1 },
    { variant: "P2_refined_multimodal", model: "haiku", repeat: 2 },
    { variant: "P3_refined_text_only", model: "haiku", repeat: 1 },
    { variant: "P2_refined_multimodal", model: "sonnet", repeat: 1 },
  ];

  const budget = new Budget(2);
  const runs = await withExperimentUser(async (userId) => {
    const out = [];
    for (const step of plan) {
      const deps = await experimentDeps(step.model, `parse_${step.variant}_${step.model}`, budget, userId);
      const items = [];
      for (const f of FIXTURES) {
        const bytes = new Uint8Array(readFileSync(path.resolve("tests/fixtures/resumes", f.file)));
        const extracted = await extractResumeText(bytes, f.kind);
        // A Word file has no visual form to send, so both "multimodal" variants read its text.
        const variant: Variant = f.kind === "docx" ? (step.variant.startsWith("P1") ? "P1_basic_text" : "P2_refined_text") : step.variant;
        const system = variant.startsWith("P1") ? BASIC_SYSTEM : PARSE_RESUME_SYSTEM;
        const request =
          variant.endsWith("multimodal")
            ? { system, documents: [{ mediaType: "application/pdf" as const, base64: Buffer.from(bytes).toString("base64"), title: "Resume" }], messages: [{ role: "user" as const, content: "Extract this resume into the schema." }] }
            : { system, messages: [{ role: "user" as const, content: textMessage(extracted.text) }] };
        const started = Date.now();
        try {
          const r = await runAI({ task: "parse_resume", userId, schema: parsedResumeSchema, request }, deps);
          const skillMap = await normalizeUnknownSkills(unknownSkills(r.output), userId);
          const got = draftFromParsed(r.output, skillMap);
          const res = { parsed: r.output, extracted, parseability: buildParseability(r.output.parseability, extracted, bytes.byteLength), costUsd: r.costUsd };
          const g = grade(f, res, got);
          items.push({
            fixture: f.name, layout: f.layout, kind: f.kind, variant, checks: g.checks, failures: g.failures, invented: g.invented,
            accuracy: (g.checks - g.failures.length - g.invented.length) / g.checks,
            multiColumnDetected: res.parseability.multi_column, tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens,
            cost: r.costUsd, latencyMs: Date.now() - started, parsed: r.output,
          });
        } catch (err) {
          items.push({ fixture: f.name, layout: f.layout, kind: f.kind, variant, error: String(err).slice(0, 300), latencyMs: Date.now() - started });
        }
      }
      out.push({ ...step, items });
      console.log(`${step.model} ${step.variant} r${step.repeat}: done · spent $${budget.spent.toFixed(3)}`);
    }
    return out;
  });

  const summary = runs.map((r) => {
    const ok = r.items.filter((i): i is Extract<typeof i, { checks: number }> => "checks" in i);
    const checks = ok.reduce((s, i) => s + i.checks, 0);
    const failures = ok.reduce((s, i) => s + i.failures.length, 0);
    const invented = ok.reduce((s, i) => s + i.invented.length, 0);
    return {
      variant: r.variant, model: r.model, repeat: r.repeat, resumes: ok.length, errors: r.items.length - ok.length,
      checks, failures, invented, fieldAccuracy: checks ? (checks - failures - invented) / checks : 0,
      twoColumnDetected: ok.find((i) => i.layout === "two-column")?.multiColumnDetected ?? null,
      meanTokensIn: mean(ok.map((i) => i.tokensIn)), meanTokensOut: mean(ok.map((i) => i.tokensOut)),
      costUsd: ok.reduce((s, i) => s + i.cost, 0), meanLatencyMs: mean(ok.map((i) => i.latencyMs)),
    };
  });
  const file = writeResults("e2-parse", { budgetSpentUsd: budget.spent, summary, runs });
  console.table(summary.map((s) => ({ variant: s.variant, model: s.model, r: s.repeat, acc: s.fieldAccuracy.toFixed(3), fail: s.failures, inv: s.invented, twoCol: s.twoColumnDetected, tokIn: Math.round(s.meanTokensIn), cost: s.costUsd.toFixed(4), err: s.errors })));
  console.log(`spent $${budget.spent.toFixed(3)} · ${file}`);
}

void main();
