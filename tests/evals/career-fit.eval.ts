import { afterAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { runCareerFit } from "@/lib/ai/tasks/career-fit";
import { pulseKey, runMarketPulse } from "@/lib/ai/tasks/market-pulse";
import { canonicalSkill } from "@/lib/skills/canonical";
import { defaultPreferences } from "@/lib/preferences/schema";
import type { Json } from "@/lib/supabase/database.types";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "../integration/helpers";

/**
 * Phase 2 acceptance: "Career Fit shows cited sources". Real web research + career fit (~10¢).
 * Every URL shown must come from the web search results. Run: pnpm eval:parse (runs all evals).
 */
afterAll(deleteTestUsers);

describe("career fit eval", () => {
  it("researches the market with real, cited sources and grounds pay", async () => {
    const role = "Software Engineer";
    const { pulse, sources, costUsd: pulseCost } = await runMarketPulse(role, "IN", defaultRunDeps());
    const sourceUrls = new Set(sources.map((s) => s.url));

    expect(sources.length, "web search returned results").toBeGreaterThan(0);
    expect(pulse.citations.length, "pulse has citations").toBeGreaterThan(0);
    for (const c of pulse.citations) expect(sourceUrls.has(c.url)).toBe(true);
    if (pulse.typical_pay.text) expect(sourceUrls.has(pulse.typical_pay.source_url)).toBe(true);
    expect(new Set(pulse.citations.map((c) => new URL(c.url).hostname)).size, "at least 2 different sites").toBeGreaterThanOrEqual(2);
    // Skills must be specific named skills (most should map to our canonical list), not broad areas.
    const known = pulse.top_skills.filter((s) => canonicalSkill(s.skill)).length;
    expect(pulse.top_skills.length).toBeGreaterThanOrEqual(5);
    expect(known, `specific skills: ${pulse.top_skills.map((s) => s.skill).join(", ")}`).toBeGreaterThanOrEqual(4);
    expect(pulseCost, "pulse cost").toBeLessThan(0.05);

    // Cache it like the pipeline does, so the e2e onboarding test reuses it.
    await admin.from("market_pulse").upsert({ key: pulseKey(role, "IN"), summary: pulse as unknown as Json, citations: pulse.citations as unknown as Json, fetched_at: new Date().toISOString() });

    const user = await createTestUser("fit", { signIn: false });
    await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    const draft = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "midlevel")!.truth);
    const prefs = { ...defaultPreferences(), target_titles: [role] };
    const { fit, costUsd: fitCost } = await runCareerFit(draft, prefs, [{ role, pulse }], user.id, defaultRunDeps());

    expect(fit.roles.length).toBeGreaterThan(0);
    const allowed = new Set([pulse.typical_pay.source_url, ...pulse.citations.map((c) => c.url)].filter(Boolean));
    for (const r of fit.roles) if (r.typical_pay.text) expect(allowed.has(r.typical_pay.source_url)).toBe(true);

    console.info(
      `pulse: ${pulse.citations.length} citations, ${pulse.top_skills.length} skills, pay "${pulse.typical_pay.text}" ($${pulseCost.toFixed(4)})\n` +
        `fit: ${fit.roles.map((r) => `${r.title} [${r.likelihood}]`).join(", ")} ($${fitCost.toFixed(4)})`,
    );
  });
});

describe("resume score rubric eval", () => {
  it("grades writing with integer scores and honest, specific fixes", async () => {
    const { runResumeScoreRubric } = await import("@/lib/ai/tasks/resume-score-rubric");
    const { scoreResume } = await import("@/lib/scoring/resume-score");
    const user = await createTestUser("rubric", { signIn: false });
    await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
    const draft = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
    const res = await runResumeScoreRubric(draft, user.id, defaultRunDeps());
    for (const d of [res.output.specificity, res.output.achievement, res.output.voice]) {
      expect(Number.isInteger(d.score)).toBe(true);
      expect(d.reason.length).toBeGreaterThan(5);
    }
    const s = scoreResume({ draft, parseability: null, demandSkills: null, rubric: res.output });
    expect(s.parts.find((p) => p.key === "writing")?.pending).toBeUndefined();
    console.info(`rubric: ${res.output.specificity.score}/${res.output.achievement.score}/${res.output.voice.score}, fixes: ${res.output.fixes.map((f) => f.fix).join(" | ")}, $${res.costUsd.toFixed(4)}`);
  });
});
