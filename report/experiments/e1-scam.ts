/**
 * Experiment 1: scam detection on labelled job posts.
 * Compares prompting techniques (basic, refined zero-shot, few-shot, few-shot + chain of thought, rules + model)
 * and models (Haiku, Sonnet one-off, GPT-OSS-20B, GPT-OSS-120B) on the original 60 posts and 24 held-out posts.
 * Run: pnpm tsx --conditions=react-server report/experiments/e1-scam.ts
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { Budget, classify, EXPERIMENT_MODELS, experimentDeps, loadEnv, mean, pool, withExperimentUser, writeResults, type ModelKey } from "./common";

loadEnv();

type Post = { label: "scam" | "real"; company: string; employment_type: string; text: string; links: string[] };
type Variant = "S1_basic" | "S2_refined_zero_shot" | "S3_few_shot" | "S4_few_shot_cot" | "S5_rules_plus_model";

const load = (file: string, set: string) =>
  (JSON.parse(readFileSync(file, "utf8")) as { posts: Post[] }).posts.map((p, i) => ({ ...p, id: `${set}-${String(i + 1).padStart(2, "0")}`, set }));

async function main() {
  const { runAI } = await import("@/lib/ai/run");
  const { SCAM_JUDGE_SYSTEM, scamJudgeRequest, scamJudgeSchema } = await import("@/lib/ai/tasks/scam-judge");
  const { wrapUntrusted } = await import("@/lib/ai/untrusted");
  const { ruleLabel, scoreScam } = await import("@/lib/harvester/scam");
  const { classifyLink } = await import("@/lib/harvester/links");

  const limit = Number(process.env.EXP_LIMIT ?? 0); // smoke test: EXP_LIMIT=2 runs 2 posts from each set
  const sets = [load("tests/fixtures/scam/posts.json", "orig"), load("report/experiments/data/scam-heldout.json", "heldout")];
  const posts = sets.flatMap((s) => (limit ? s.slice(0, limit) : s));
  const rules = (p: Post) => scoreScam({ text: p.text, company: p.company, employmentType: p.employment_type, linkKinds: p.links.map((l) => classifyLink(l, { company: p.company })) });

  // ── Prompt variants ────────────────────────────────────────────────
  const basicSchema = z.object({ label: z.enum(["scam", "real"]) });
  const BASIC_SYSTEM = "Is this job post a scam? Answer in JSON.";
  const basicMessage = (p: Post) => `${p.text}\n${p.links.join("\n")}`;

  const refinedMessage = (p: Post) =>
    `Company: ${p.company || "(not named)"}\nRole type: ${p.employment_type}\nApply link on the employer's own site: ${rules(p).employerLink ? "yes" : "no"}\n\n${wrapUntrusted(`${p.text}\n${p.links.join("\n")}`, "job_post")}`;

  // Worked examples, written for this experiment and not part of either test set.
  const FEW_SHOT: { post: Post; answer: z.infer<typeof scamJudgeSchema> }[] = [
    { post: { label: "scam", company: "Tech Mahindra", employment_type: "full_time", text: "Tech Mahindra direct hiring for voice process. Pay Rs 1,500 for your uniform and ID card before the joining date. Call HR on 98000 00201.", links: [] }, answer: { label: "likely_scam", reasons: ["fee", "personal_contact_only"] } },
    { post: { label: "scam", company: "", employment_type: "part_time", text: "Work from home: like Instagram posts and earn Rs 200 per task. Join our Telegram group to start today.", links: ["https://t.me/insta_task_earn"] }, answer: { label: "likely_scam", reasons: ["task_or_investment", "personal_contact_only", "unnamed_company"] } },
    { post: { label: "real", company: "", employment_type: "full_time", text: "Hiring telecallers for a Pune office, Rs 18,000 per month. Contact Ramesh on WhatsApp 98000 00202.", links: ["https://wa.me/919800000202"] }, answer: { label: "suspicious", reasons: ["personal_contact_only", "unnamed_company"] } },
    { post: { label: "real", company: "PhonePe", employment_type: "full_time", text: "PhonePe is hiring Backend Engineers (1 to 3 years, Java or Kotlin) in Bengaluru. Apply on PhonePe Careers.", links: ["https://www.phonepe.com/careers/backend-engineer"] }, answer: { label: "legit", reasons: [] } },
    { post: { label: "real", company: "Cognizant", employment_type: "full_time", text: "Cognizant GenC hiring for 2026 graduates. Apply on the Cognizant careers portal. Cognizant never charges a fee for any recruitment activity.", links: ["https://careers.cognizant.com/global/en/genc-2026"] }, answer: { label: "legit", reasons: [] } },
  ];
  const fewShotMessages = FEW_SHOT.flatMap((e) => [
    { role: "user" as const, content: refinedMessage(e.post) },
    { role: "assistant" as const, content: JSON.stringify(e.answer) },
  ]);

  const cotSchema = z.object({ analysis: z.string(), label: scamJudgeSchema.shape.label, reasons: scamJudgeSchema.shape.reasons });
  const COT_SYSTEM = `${SCAM_JUDGE_SYSTEM}
Think step by step before deciding. In "analysis", check each sign in turn in at most five short sentences:
is the employer named; is any money asked for; how is contact made; where does the apply link go; is the pay realistic.
Then give label and reasons that follow from your analysis.`;

  // ── One classification ─────────────────────────────────────────────
  async function judge(variant: Variant, model: ModelKey, p: Post, deps: Awaited<ReturnType<typeof experimentDeps>>, userId: string) {
    const task = EXPERIMENT_MODELS[model].provider === "groq" ? "scam_judge" : "jd_extract"; // a task routed to the model's provider
    const started = Date.now();
    const call = async <S extends z.ZodType>(system: string, messages: { role: "user" | "assistant"; content: string }[], schema: S) =>
      runAI({ task, userId, schema, request: { system, messages } }, deps);

    let label: string;
    let reasons: string[] = [];
    let analysis: string | undefined;
    let tokensIn = 0, tokensOut = 0, cost = 0;
    let usedModel = true;

    if (variant === "S1_basic") {
      const r = await call(BASIC_SYSTEM, [{ role: "user", content: basicMessage(p) }], basicSchema);
      label = r.output.label === "scam" ? "likely_scam" : "legit";
      ({ inputTokens: tokensIn, outputTokens: tokensOut } = r.usage); cost = r.costUsd;
    } else if (variant === "S2_refined_zero_shot" || variant === "S3_few_shot") {
      const messages = [...(variant === "S3_few_shot" ? fewShotMessages : []), { role: "user" as const, content: refinedMessage(p) }];
      const r = await call(SCAM_JUDGE_SYSTEM, messages, scamJudgeSchema);
      label = r.output.label; reasons = r.output.reasons;
      ({ inputTokens: tokensIn, outputTokens: tokensOut } = r.usage); cost = r.costUsd;
    } else if (variant === "S4_few_shot_cot") {
      const messages = [...fewShotMessages, { role: "user" as const, content: refinedMessage(p) }];
      const r = await call(COT_SYSTEM, messages, cotSchema);
      label = r.output.label; reasons = r.output.reasons; analysis = r.output.analysis;
      ({ inputTokens: tokensIn, outputTokens: tokensOut } = r.usage); cost = r.costUsd;
    } else {
      // Production design (D-024): rules first; the model only sees posts the rules find borderline.
      const r = rules(p);
      const byRules = ruleLabel(r);
      if (byRules === "borderline") {
        const req = scamJudgeRequest({ text: `${p.text}\n${p.links.join("\n")}`, company: p.company, role: p.employment_type, flags: r.flags, employerLink: r.employerLink });
        const j = await call(req.system, req.messages, scamJudgeSchema);
        label = j.output.label; reasons = j.output.reasons;
        ({ inputTokens: tokensIn, outputTokens: tokensOut } = j.usage); cost = j.costUsd;
      } else {
        label = byRules === "likely_scam" ? "likely_scam" : "legit";
        reasons = r.flags;
        usedModel = false;
      }
    }
    return { id: (p as Post & { id: string }).id, set: (p as Post & { set: string }).set, truth: p.label, label, reasons, analysis, tokensIn, tokensOut, cost, latencyMs: Date.now() - started, usedModel };
  }

  const plan: { variant: Variant; model: ModelKey; repeat: number }[] = [
    ...(["S1_basic", "S2_refined_zero_shot", "S3_few_shot", "S4_few_shot_cot", "S5_rules_plus_model"] as const).map((variant) => ({ variant, model: "haiku" as const, repeat: 1 })),
    { variant: "S3_few_shot", model: "haiku", repeat: 2 },
    { variant: "S3_few_shot", model: "haiku", repeat: 3 },
    { variant: "S2_refined_zero_shot", model: "sonnet", repeat: 1 },
    { variant: "S3_few_shot", model: "sonnet", repeat: 1 },
    { variant: "S1_basic", model: "oss20", repeat: 1 },
    { variant: "S3_few_shot", model: "oss20", repeat: 1 },
    { variant: "S1_basic", model: "oss120", repeat: 1 },
    { variant: "S3_few_shot", model: "oss120", repeat: 1 },
    { variant: "S5_rules_plus_model", model: "oss120", repeat: 1 },
  ];

  const budget = new Budget(3);
  const runs = await withExperimentUser(async (userId) => {
    // Anthropic runs in parallel; each Groq model runs one call at a time (free-plan rate limits).
    const byLane = new Map<string, typeof plan>();
    for (const p of plan) {
      const lane = EXPERIMENT_MODELS[p.model].provider === "groq" ? p.model : "anthropic";
      byLane.set(lane, [...(byLane.get(lane) ?? []), p]);
    }
    const out: { variant: Variant; model: ModelKey; repeat: number; items: Awaited<ReturnType<typeof judge>>[] }[] = [];
    await Promise.all(
      [...byLane.entries()].map(async ([lane, lanePlan]) => {
        for (const step of lanePlan) {
          const deps = await experimentDeps(step.model, `scam_${step.variant}_${step.model}`, budget, userId);
          const items = await pool(posts, lane === "anthropic" ? 6 : 1, async (p) => {
            try {
              return await judge(step.variant, step.model, p, deps, userId);
            } catch (err) {
              return { id: p.id, set: p.set, truth: p.label, label: "error", reasons: [], analysis: String(err).slice(0, 200), tokensIn: 0, tokensOut: 0, cost: 0, latencyMs: 0, usedModel: true };
            }
          });
          out.push({ ...step, items });
          console.log(`${step.model} ${step.variant} r${step.repeat}: done (${items.filter((i) => i.label === "error").length} errors) · spent $${budget.spent.toFixed(3)}`);
        }
      }),
    );
    return out;
  });

  // ── Rules alone (no model) ─────────────────────────────────────────
  const rulesOnly = posts.map((p) => {
    const l = ruleLabel(rules(p));
    return { id: p.id, set: p.set, truth: p.label, label: l === "likely_scam" ? "likely_scam" : l === "borderline" ? "suspicious" : "legit" };
  });

  const metricsFor = (items: { truth: string; label: string; set: string }[], set?: string) => {
    const scoped = items.filter((i) => (!set || i.set === set) && i.label !== "error");
    return {
      flagged: classify(scoped.map((i) => ({ truth: i.truth === "scam", predicted: i.label === "likely_scam" || i.label === "suspicious" }))),
      strict: classify(scoped.map((i) => ({ truth: i.truth === "scam", predicted: i.label === "likely_scam" }))),
      suspicious: scoped.filter((i) => i.label === "suspicious").length,
      errors: items.filter((i) => (!set || i.set === set) && i.label === "error").length,
    };
  };

  const summary = [
    { variant: "R0_rules_only", model: "none", repeat: 1, all: metricsFor(rulesOnly), orig: metricsFor(rulesOnly, "orig"), heldout: metricsFor(rulesOnly, "heldout"), meanTokensIn: 0, meanTokensOut: 0, costUsd: 0, meanLatencyMs: 0, modelCalls: 0 },
    ...runs.map((r) => ({
      variant: r.variant,
      model: r.model,
      repeat: r.repeat,
      all: metricsFor(r.items),
      orig: metricsFor(r.items, "orig"),
      heldout: metricsFor(r.items, "heldout"),
      meanTokensIn: mean(r.items.filter((i) => i.usedModel).map((i) => i.tokensIn)),
      meanTokensOut: mean(r.items.filter((i) => i.usedModel).map((i) => i.tokensOut)),
      costUsd: r.items.reduce((s, i) => s + i.cost, 0),
      meanLatencyMs: mean(r.items.filter((i) => i.usedModel).map((i) => i.latencyMs)),
      modelCalls: r.items.filter((i) => i.usedModel).length,
    })),
  ];

  // Consistency: the same prompt three times on Haiku.
  const repeats = runs.filter((r) => r.model === "haiku" && r.variant === "S3_few_shot").map((r) => new Map(r.items.map((i) => [i.id, i.label])));
  const agree = posts.filter((p) => new Set(repeats.map((m) => m.get(p.id))).size === 1).length;

  const file = writeResults("e1-scam", { posts: posts.length, budgetSpentUsd: budget.spent, consistency: { runs: repeats.length, identicalLabels: agree, of: posts.length }, summary, rulesOnly, runs });
  console.table(summary.map((s) => ({ variant: s.variant, model: s.model, r: s.repeat, acc: s.all.flagged.accuracy.toFixed(3), f1: s.all.flagged.f1.toFixed(3), fpr: s.all.flagged.falsePositiveRate.toFixed(3), heldoutAcc: s.heldout.flagged.accuracy.toFixed(3), strictAcc: s.all.strict.accuracy.toFixed(3), tokIn: Math.round(s.meanTokensIn), cost: s.costUsd.toFixed(4), err: s.all.errors })));
  console.log(`consistency (Haiku S3 x${repeats.length}): ${agree}/${posts.length} identical · spent $${budget.spent.toFixed(3)} · ${file}`);
}

void main();
