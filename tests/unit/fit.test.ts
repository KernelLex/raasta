import { describe, expect, it } from "vitest";
import { buildIdMap, TAILOR_SYSTEM, vaultForPrompt } from "@/lib/ai/tasks/tailor";
import { fitAdvice, fitBand } from "@/lib/jobs/fit";
import { scoreMatch, type MatchBreakdown, type MatchJob, type MatchProfile } from "@/lib/jobs/match";
import { fetchAll, PAGE_ROWS } from "@/lib/supabase/paging";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { vaultSkills } from "@/lib/vault/skills";

// Synthetic person: Spring Boot and Redis appear only in a bullet, not on the skills list.
const vault = vaultDraftSchema.parse({
  basics: { full_name: "Test Person" },
  skills: [{ name: "Java" }, { name: "MySQL" }],
  experiences: [
    { id: "00000000-0000-4000-8000-000000000001", title: "Backend Intern", company: "Acme Labs", start: "2025-06", bullets: [{ id: "00000000-0000-4000-8000-000000000002", text: "Built REST APIs with Spring Boot and cut response time with Redis caching." }] },
  ],
  projects: [{ id: "00000000-0000-4000-8000-000000000003", name: "Expense app", tech: ["Kotlin"], bullets: [{ id: "00000000-0000-4000-8000-000000000004", text: "Shipped an Android app used by 40 people." }] }],
});

describe("vaultSkills", () => {
  it("counts skills shown in experience text, and marks the ones the list leaves out", () => {
    const s = vaultSkills(vault);
    expect(s.listed).toEqual(expect.arrayContaining(["Java", "MySQL", "Kotlin"]));
    expect(s.reframe).toEqual(expect.arrayContaining(["Spring Boot", "Redis"]));
    expect(s.shown).toEqual(expect.arrayContaining(["Java", "Spring Boot", "Redis", "Kotlin"]));
    expect(s.reframe).not.toContain("Java");
  });

  it("tells the tailoring prompt which skills it may bring forward", () => {
    const text = vaultForPrompt(vault, buildIdMap(vault));
    expect(text).toMatch(/SHOWN IN EXPERIENCE[^\n]*Spring Boot/);
    expect(TAILOR_SYSTEM).toContain("SHOWN IN EXPERIENCE skills");
  });
});

describe("matching with experience the skills list leaves out", () => {
  const s = vaultSkills(vault);
  const profile: MatchProfile = {
    skills: s.shown, reframeSkills: s.reframe, years: 0, seniority: "entry", countries: ["IN"], cities: ["Pune"], remotePref: ["onsite", "hybrid", "remote"],
    openToRelocate: true, needsVisa: false, employmentTypes: ["full_time"], salaryMin: null, salaryCurrency: "INR", targetTitles: ["Backend Developer"],
    graduationYear: null, branch: null, degree: null, cgpa: null,
  };
  const job: MatchJob = {
    id: "j", title: "Backend Developer", country: "IN", city: "Pune", remote: "onsite", employment_type: "full_time", seniority: null, years_min: null, years_max: null,
    salary_min: null, salary_max: null, salary_currency: null, skills: [], req: { must_have_skills: ["Java", "Spring Boot", "Kafka"] }, eligibility: null,
    verification: "unverified", posted_at: new Date().toISOString(), first_seen_at: null, similarity: null,
  };

  it("counts Spring Boot as matched and marks it for reframing; Kafka stays a gap", () => {
    const r = scoreMatch(profile, job);
    if ("excluded" in r) throw new Error(r.excluded);
    expect(r.breakdown.matched_skills).toEqual(expect.arrayContaining(["Java", "Spring Boot"]));
    expect(r.breakdown.reframe_skills).toEqual(["Spring Boot"]);
    expect(r.breakdown.missing_must_haves).toEqual(["Apache Kafka"]);
  });
});

describe("fitAdvice", () => {
  const b = (over: Partial<MatchBreakdown>): MatchBreakdown => ({ components: [], matched_skills: [], missing_must_haves: [], missing_nice: [], ...over });

  it("bands go best to worst", () => {
    expect([80, 65, 50, 30].map(fitBand)).toEqual(["strong", "good", "medium", "stretch"]);
  });

  it("says Raasta handles it when only wording is missing", () => {
    const a = fitAdvice(58, b({ reframe_skills: ["Spring Boot"], missing_nice: ["Docker"] }));
    expect(a.reframeOnly).toBe(true);
    expect(a.summary).toContain("Raasta names it in the tailored resume");
  });

  it("names what to focus on when a must-have is missing", () => {
    const a = fitAdvice(50, b({ reframe_skills: ["Redis"], missing_must_haves: ["Kafka", "Docker"] }));
    expect(a.reframeOnly).toBe(false);
    expect(a.focus).toEqual(["Kafka", "Docker"]);
    expect(a.summary).toBe("Raasta brings forward your Redis work in the tailored resume. To fit this job best, focus on Kafka and Docker.");
  });

  it("works on matches scored before reframe_skills existed", () => {
    const a = fitAdvice(40, { components: [{ key: "location", label: "Location", weight: 0.1, value: 0.4, points: 4 }], matched_skills: ["Java"], missing_must_haves: [], missing_nice: [] });
    expect(a.reframe).toEqual([]);
    expect(a.summary).toContain("the location");
  });
});

describe("fetchAll", () => {
  it("keeps reading past the 1000-row cap until a short page", async () => {
    const total = PAGE_ROWS * 2 + 5;
    const seen: [number, number][] = [];
    const rows = await fetchAll("t", async (from, to) => {
      seen.push([from, to]);
      return { data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i), error: null };
    });
    expect(rows).toHaveLength(total);
    expect(seen).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("stops on an error instead of returning part of the rows", async () => {
    await expect(fetchAll("t", async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("t: boom");
  });
});

describe("fitAdvice when a posting lists no skills", () => {
  it("doesn't claim the vault covers skills that were never listed", () => {
    const a = fitAdvice(66, { components: [], matched_skills: [], missing_must_haves: [], missing_nice: [] });
    expect(a.summary).toContain("doesn't list specific skills");
  });
});
