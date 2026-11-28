import { describe, expect, it } from "vitest";
import { collectBatch, submitBatch } from "@/lib/ai/batch";
import { recordUsage } from "@/lib/ai/metering";
import { jdExtractRequest, jdExtractSchema, type JdExtract } from "@/lib/ai/tasks/jd-extract";
import { admin } from "../integration/helpers";

/**
 * jd_extract through the real Message Batches API on 5 crawled jobs (~0.1¢). Batches can take minutes.
 * Run: pnpm vitest run --config vitest.evals.config.mts tests/evals/jd-extract.eval.ts
 */
describe("jd_extract batch eval", () => {
  it("extracts valid requirements at the batch price and records usage", { timeout: 1_500_000 }, async () => {
    const { data: jobs } = await admin
      .from("jobs")
      .select("id, title, company, description")
      .eq("is_active", true)
      .eq("city", "Bengaluru")
      .ilike("title", "%engineer%")
      .not("description", "is", null)
      .limit(5);
    expect(jobs?.length).toBe(5);

    const batchId = await submitBatch("jd_extract", jobs!.map((j) => ({ customId: j.id, request: jdExtractRequest(j) })), jdExtractSchema);
    let outcome = await collectBatch<JdExtract>("jd_extract", batchId, jdExtractSchema);
    const started = Date.now();
    while (outcome.status !== "ended" && Date.now() - started < 1_400_000) {
      await new Promise((r) => setTimeout(r, 20_000));
      outcome = await collectBatch<JdExtract>("jd_extract", batchId, jdExtractSchema);
    }
    if (outcome.status !== "ended") throw new Error("batch did not finish in time");

    let total = 0;
    for (const r of outcome.results) {
      await recordUsage({ userId: null, task: "jd_extract", provider: "anthropic", model: outcome.model, usage: r.usage, costUsd: r.costUsd, latencyMs: 0, ok: Boolean(r.output), error: r.error });
      total += r.costUsd;
    }
    const ok = outcome.results.filter((r) => r.output);
    expect(ok.length).toBeGreaterThanOrEqual(4);
    for (const r of ok) expect(r.output!.must_have_skills.length + r.output!.nice_to_have_skills.length).toBeGreaterThan(0);
    expect(total).toBeLessThan(0.02);
    console.info(`batch ${batchId}: ${ok.length}/5 ok in ${Math.round((Date.now() - started) / 1000)}s, $${total.toFixed(5)}`);
    for (const r of ok) console.info(`  ${r.customId.slice(0, 8)} must=${r.output!.must_have_skills.join(",")} years=${r.output!.years_min}-${r.output!.years_max} ${r.output!.seniority}`);
  });
});
