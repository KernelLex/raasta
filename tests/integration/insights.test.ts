import { afterAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { runCareerFitV2 } from "@/lib/ai/tasks/career-fit";
import { runLearningRoadmap } from "@/lib/ai/tasks/learning-roadmap";
import { MATCH_THRESHOLD } from "@/lib/insights/fit";
import { DEMAND } from "@/lib/insights/skill-demand";
import { loadMatchedJobs, refreshSkillDemand } from "@/lib/insights/store";
import { recomputeMatches } from "@/lib/jobs/pipeline";
import { defaultPreferences } from "@/lib/preferences/schema";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 7 acceptance (BUILD.md §17) against the real job data. */
afterAll(deleteTestUsers);

describe("skill demand", () => {
  it("numbers match a direct SQL count", async () => {
    const now = Date.now();
    await refreshSkillDemand(admin, now);
    const from = new Date(now - DEMAND.windowDays * 86_400_000).toISOString();
    const to = new Date(now).toISOString();
    const inWindow = `and(posted_at.gte.${from},posted_at.lte.${to}),and(posted_at.is.null,first_seen_at.gte.${from},first_seen_at.lte.${to})`;
    const base = () => admin.from("jobs").select("id", { count: "exact", head: true }).is("added_by", null).neq("verification", "likely_scam").eq("country", "IN").or(inWindow);

    const { data: rows } = await admin.from("skill_demand").select("skill, job_count, total, share").eq("family", "all").eq("country", "IN").eq("city", "").order("share", { ascending: false }).limit(5);
    expect(rows?.length).toBeGreaterThan(0);
    const { count: total } = await base();
    for (const r of rows!) {
      const { count } = await base().contains("skills", [r.skill]);
      expect({ skill: r.skill, count: r.job_count, total: r.total }).toEqual({ skill: r.skill, count, total });
      expect(Number(r.share)).toBeCloseTo(count! / total!, 4);
    }
  });
});

describe.runIf(process.env.RUN_LIVE_AI === "1")("live (a few cents)", () => {
  it("learning roadmap: every link comes from the search results", async () => {
    const u = await createTestUser("roadmap", { signIn: false });
    const { roadmap, sources } = await runLearningRoadmap(
      { role: "Software Engineer", country: "IN", gaps: [{ skill: "Docker", share: 0.3, jobs: 31 }, { skill: "SQL", share: 0.25, jobs: 26 }] },
      u.id,
      defaultRunDeps(),
    );
    const allowed = new Set(sources.map((s) => s.url.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase()));
    const links = roadmap.items.flatMap((i) => i.resources.map((r) => r.url));
    expect(roadmap.items.length).toBeGreaterThan(0);
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(allowed.has(l.replace(/#.*$/, "").replace(/\/+$/, "").replace(/^http:/, "https:").toLowerCase())).toBe(true);
  });

  it("career fit v2 points at real jobs from the user's own matches", async () => {
    const u = await createTestUser("fit2", { signIn: false });
    await admin.from("preferences").upsert({ user_id: u.id, target_titles: ["Software Engineer"], countries: ["IN"], cities: ["Bengaluru"], remote_pref: ["onsite", "hybrid", "remote"], seniority: "entry", years_experience: 0, employment_types: ["full_time", "intern"] });
    await recomputeMatches(admin, u.id);
    const matches = await loadMatchedJobs(admin, u.id);
    const strong = matches.filter((m) => m.score >= MATCH_THRESHOLD);
    expect(strong.length).toBeGreaterThan(0);
    const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
    const prefs = { ...defaultPreferences(), target_titles: ["Software Engineer"], countries: ["IN"] };
    const { fit } = await runCareerFitV2(vault, prefs, [{ label: "software engineering", total: 100, skills: [{ skill: "Python", share: 0.47, have: true }, { skill: "AWS", share: 0.5, have: false }] }], strong.slice(0, 12), strong.length, u.id, defaultRunDeps());
    const ids = new Set(matches.map((m) => m.id));
    const sampled = fit.roles.flatMap((r) => r.sample_jobs);
    expect(sampled.length).toBeGreaterThan(0);
    for (const j of sampled) expect(ids.has(j.id)).toBe(true);
  });
});
