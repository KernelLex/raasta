import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { groundCareerFitV2, runCareerFitV2, type FitJob } from "@/lib/ai/tasks/career-fit";
import { groundRoadmap, runLearningRoadmap } from "@/lib/ai/tasks/learning-roadmap";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { jobsForRole, postedPay, type MatchedJob } from "@/lib/insights/fit";
import { computeSkillDemand, familyForTitle, roadmapGaps, type DemandJob } from "@/lib/insights/skill-demand";
import { defaultPreferences } from "@/lib/preferences/schema";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/** Phase 7 (BUILD.md §13): skill demand maths, roadmap grounding, Career Fit v2 grounding. */
const NOW = Date.parse("2026-11-28T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const job = (title: string, skills: string[], d: number, city: string | null = "Bengaluru", country = "IN"): DemandJob => ({ title, skills, country, city, at: daysAgo(d) });

describe("skill demand", () => {
  const jobs: DemandJob[] = [
    // 10 software jobs in the last 30 days: Python in 6, SQL in 3 (one listed twice), Java in 1.
    ...Array.from({ length: 6 }, (_, i) => job("Backend Engineer", ["Python", "SQL"].slice(0, i < 3 ? 2 : 1), 5 + i)),
    ...Array.from({ length: 3 }, () => job("Frontend Developer", ["React", "React"], 10, "Pune")),
    job("Software Engineer", ["Java"], 29),
    // 10 software jobs in the 30 days before: Python in 2.
    ...Array.from({ length: 10 }, (_, i) => job("Software Engineer", i < 2 ? ["Python"] : ["Go"], 40)),
    // Out of window / no country / in the future: ignored.
    job("Software Engineer", ["Python"], 70),
    { title: "Software Engineer", skills: ["Python"], country: null, city: null, at: daysAgo(3) },
    job("Software Engineer", ["Python"], -2),
    // Sales job: counts for "all", not "software".
    job("Sales Manager", ["Salesforce", "SQL"], 3),
  ];
  const rows = computeSkillDemand(jobs, NOW);
  const row = (skill: string, family: string, city = "") => rows.find((r) => r.skill === skill && r.family === family && r.country === "IN" && r.city === city);

  it("share = jobs asking for the skill / jobs in the window, per family", () => {
    expect(row("Python", "software")).toMatchObject({ job_count: 6, total: 10, share: 0.6, prev_share: 0.2, trend: 0.4 });
    expect(row("SQL", "software")).toMatchObject({ job_count: 3, total: 10, share: 0.3 });
    expect(row("React", "software")).toMatchObject({ job_count: 3 }); // a skill listed twice counts once per job
    expect(row("Python", "all")).toMatchObject({ job_count: 6, total: 11 });
    expect(row("SQL", "all")).toMatchObject({ job_count: 4, total: 11 });
    expect(row("Salesforce", "software")).toBeUndefined();
  });

  it("drops thin data: skills in fewer than 2 jobs, families or cities with too few jobs", () => {
    expect(row("Java", "software")).toBeUndefined();
    expect(row("Python", "software", "Bengaluru")).toBeUndefined(); // 7 jobs < 30 needed for a city
    const many = computeSkillDemand(Array.from({ length: 30 }, () => job("Data Analyst", ["SQL"], 3)), NOW);
    expect(many.find((r) => r.family === "data" && r.city === "Bengaluru")).toMatchObject({ share: 1, total: 30, prev_share: null, trend: null });
  });

  it("families and gaps", () => {
    expect(familyForTitle("Data Analyst")).toBe("data");
    expect(familyForTitle("Full Stack Developer")).toBe("software");
    expect(familyForTitle("Astronaut")).toBe("all");
    const gaps = roadmapGaps({ skills: [
      { skill: "Python", share: 0.6, count: 6, have: true },
      { skill: "SQL", share: 0.3, count: 3, have: false },
      { skill: "React", share: 0.3, count: 3, have: false },
    ] });
    expect(gaps).toEqual([{ skill: "SQL", share: 0.3, jobs: 3 }, { skill: "React", share: 0.3, jobs: 3 }]);
  });
});

const deps = (provider: ProviderCall): RunDeps => ({ checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 });

describe("learning roadmap", () => {
  it("keeps only links that came back from web search", async () => {
    const output = {
      items: [
        {
          skill: "SQL",
          why: "Asked for in 30% of jobs.",
          time_estimate: "3 weeks",
          resources: [
            { title: "SQL tutorial", url: "https://www.postgresql.org/docs/current/tutorial.html", kind: "docs" },
            { title: "Made up", url: "https://example.com/invented", kind: "course" },
          ],
        },
      ],
    };
    const provider = vi.fn<ProviderCall>(async (route) => ({
      text: JSON.stringify(output),
      model: route.model,
      usage: emptyUsage(),
      stopReason: "end_turn",
      sources: [{ url: "https://www.postgresql.org/docs/current/tutorial.html/", title: "PostgreSQL tutorial" }],
    }));
    const { roadmap } = await runLearningRoadmap({ role: "Data Analyst", country: "IN", gaps: [{ skill: "SQL", share: 0.3, jobs: 3 }] }, "u1", deps(provider));
    expect(roadmap.items[0].resources.map((r) => r.url)).toEqual(["https://www.postgresql.org/docs/current/tutorial.html"]);
    // Only skill names, role and country go to search: no user data.
    expect(provider.mock.calls[0][1].messages[0].content).toBe("Role: Data Analyst\nCountry: IN\nSkills to learn, most in demand first:\n- SQL: asked for in 30% of Data Analyst jobs (3 recent posts)");
    expect(groundRoadmap(output as never, []).items[0].resources).toEqual([]);
  });
});

describe("career fit v2", () => {
  const jobs: FitJob[] = [
    { id: "11111111-1111-4111-8111-111111111111", title: "Data Analyst", company: "Synthetic A", score: 81 },
    { id: "22222222-2222-4222-8222-222222222222", title: "Business Analyst", company: "Synthetic B", score: 64 },
  ];

  it("sample jobs map back to real matches; unknown refs are dropped", () => {
    const fit = groundCareerFitV2(
      { roles: [{ title: "Data Analyst", seniority: "entry", likelihood: "high", why: "x", gaps: [], sample_jobs: ["J1", "J9", "J1", "j2"] }], next_step: "Apply." },
      jobs,
    );
    expect(fit.roles[0].sample_jobs.map((j) => j.id)).toEqual([jobs[0].id, jobs[1].id]);
  });

  it("prompt carries real demand and matches, not web research", async () => {
    const reply = { roles: [{ title: "Data Analyst", seniority: "entry", likelihood: "medium", why: "You know SQL.", gaps: ["Power BI"], sample_jobs: ["J1"] }], next_step: "Learn Power BI." };
    const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(reply), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
    const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
    const prefs = { ...defaultPreferences(), target_titles: ["Data Analyst"], countries: ["IN"] };
    const { fit } = await runCareerFitV2(vault, prefs, [{ label: "data and analytics", total: 25, skills: [{ skill: "SQL", share: 0.48, have: true }] }], jobs, 37, "u1", deps(provider));
    const prompt = provider.mock.calls[0][1].messages[0].content as string;
    expect(prompt).toContain("25 data and analytics jobs posted in the last 30 days");
    expect(prompt).toContain("SQL 48% (has it)");
    expect(prompt).toContain("37 jobs in their feed score 50 or more");
    expect(prompt).toContain("J1: Data Analyst at Synthetic A (match 81/100)");
    expect(provider.mock.calls[0][0].tools ?? []).toEqual([]);
    expect(fit.roles[0].sample_jobs[0].id).toBe(jobs[0].id);
  });

  it("pay only from salaries actually posted on matching jobs", () => {
    const m = (title: string, score: number, min: number | null, max: number | null, currency = "INR"): MatchedJob => ({ id: title + score, title, company: "S", score, salary_min: min, salary_max: max, salary_currency: currency, salary_period: "year" });
    const matches = [m("Data Analyst", 80, 600_000, 800_000), m("Data Analyst", 70, 500_000, 700_000), m("Data Analyst", 60, 800_000, 1_000_000), m("Data Analyst", 40, 2_000_000, 3_000_000), m("Sales Manager", 90, 900_000, 900_000)];
    const fitting = jobsForRole("Data Analyst", matches);
    expect(fitting).toHaveLength(3); // score ≥ 50 and the title fits
    expect(postedPay(fitting)).toEqual({ text: "₹6.5–8 LPA", source_label: "from 3 salaries posted on these jobs" });
    expect(postedPay(fitting.slice(0, 2))).toBeNull();
    expect(postedPay([m("Data Analyst", 80, 60_000, 80_000, "USD"), ...fitting.slice(0, 2)])).toBeNull();
  });
});
