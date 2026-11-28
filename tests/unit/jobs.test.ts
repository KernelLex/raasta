import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { boardFromUrl } from "@/lib/jobs/discover-boards";
import { isRelevantLocation, parseLocation } from "@/lib/jobs/location";
import { allocatePoints, scoreMatch, type MatchJob, type MatchProfile } from "@/lib/jobs/match";
import { planQueries, remainingCalls } from "@/lib/jobs/query-planner";
import { titleFits } from "@/lib/jobs/roles";
import { parseAshby, parseGreenhouse, parseLever } from "@/lib/jobs/sources/ats";
import { parseAdzuna, parseJSearch } from "@/lib/jobs/sources/aggregators";
import { cleanCompanyName, companyKey, dedupeKey, htmlToText, seniorityFromTitle } from "@/lib/jobs/text";
import { normalizePosting } from "@/lib/jobs/types";

const fx = (f: string) => JSON.parse(readFileSync(path.resolve(__dirname, "../fixtures/jobs", f), "utf8"));

describe("parseLocation", () => {
  it.each([
    ["Bangalore, Karnataka, India", { country: "IN", city: "Bengaluru", remote: "onsite" }],
    ["Remote - India", { country: "IN", city: null, remote: "remote" }],
    ["Hybrid (Gurgaon)", { country: "IN", city: "Gurugram", remote: "hybrid" }],
    ["Remote", { country: null, city: null, remote: "remote" }],
    ["London, UK", { country: "GB", city: "London", remote: "onsite" }],
    ["Pune, Maharashtra", { country: "IN", city: "Pune", remote: "onsite" }],
    ["Greater Bengaluru Area", { country: "IN", city: "Bengaluru", remote: "onsite" }],
  ])("%s", (raw, want) => expect(parseLocation(raw)).toEqual(want));

  it("keeps India + global remote + APAC remote, drops other countries", () => {
    const keep = (raw: string) => isRelevantLocation(parseLocation(raw), raw, ["IN"]);
    expect(keep("Mumbai")).toBe(true);
    expect(keep("Remote")).toBe(true);
    expect(keep("Remote, APAC")).toBe(true);
    expect(keep("San Francisco, CA")).toBe(false);
    expect(keep("Remote - United States")).toBe(false);
  });
});

describe("ATS adapters on saved real responses", () => {
  const checks = (jobs: ReturnType<typeof parseGreenhouse>) => {
    expect(jobs.length).toBe(5);
    const normalized = jobs.map((p) => normalizePosting(p, ["IN"])).filter(Boolean);
    expect(normalized.length).toBeGreaterThanOrEqual(3);
    for (const n of normalized) {
      expect(n!.country === "IN" || n!.remote === "remote").toBe(true);
      expect(n!.apply_priority).toBe(3);
      expect(n!.apply_url).toMatch(/^https:\/\//);
      expect(n!.dedupe_key).toMatch(/^[0-9a-f]{40}$/);
      expect(n!.description).not.toMatch(/<\/?[a-z]+>|&lt;/i);
    }
    return normalized;
  };
  it("Greenhouse (Razorpay)", () => {
    const n = checks(parseGreenhouse(fx("greenhouse.json"), "razorpaysoftwareprivatelimited", "Razorpay Software Private Limited"));
    expect(n[0]!.company).toBe("Razorpay");
    expect(n[0]!.ats_board_token).toBe("razorpaysoftwareprivatelimited");
  });
  it("Lever (Meesho)", () => checks(parseLever(fx("lever.json"), "meesho", "meesho")));
  it("Ashby (Sarvam)", () => checks(parseAshby(fx("ashby.json"), "sarvam", "sarvam")));
});

describe("aggregator adapters", () => {
  it("JSearch prefers an employer ATS link and discovers the board", () => {
    const [dup, direct, viaLever] = parseJSearch(fx("jsearch.json"));
    expect(dup.applyPriority).toBe(3);
    expect(dup.atsType).toBe("greenhouse");
    expect(dup.applyUrl).toContain("greenhouse.io");
    expect(direct.applyPriority).toBe(2);
    expect(direct.salary).toMatchObject({ min: 900000, max: 1400000, currency: "INR", source: "estimated" });
    expect(viaLever.atsToken).toBe("remotefirstco");
  });

  it("Adzuna strips HTML and marks predicted pay as an estimate", () => {
    const [a, b] = parseAdzuna(fx("adzuna.json"), "in");
    expect(a.title).toBe("Data Analyst - Fresher");
    expect(a.salary?.source).toBe("estimated");
    expect(a.salary?.currency).toBe("INR");
    expect(b.salary).toBeNull();
  });
});

describe("de-duplication keys", () => {
  it("the same job from Greenhouse and JSearch gets the same key", () => {
    const gh = normalizePosting(parseGreenhouse(fx("greenhouse.json"), "razorpaysoftwareprivatelimited", "Razorpay Software Private Limited")[0], ["IN"])!;
    const js = normalizePosting(parseJSearch(fx("jsearch.json"))[0], ["IN"])!;
    expect(js.dedupe_key).toBe(gh.dedupe_key);
  });
  it("ignores legal and filler words in company names", () => {
    expect(companyKey("Razorpay Software Private Limited")).toBe(companyKey("Razorpay"));
    expect(companyKey("Synthetic Fintech Pvt Ltd")).toBe("syntheticfintech");
    expect(dedupeKey("Acme Inc", "SDE", "Pune")).toBe(dedupeKey("acme", "S.D.E.", "pune"));
    expect(cleanCompanyName("Razorpay Software Private Limited")).toBe("Razorpay");
    expect(cleanCompanyName("Rubrik Job Board")).toBe("Rubrik");
  });
});

describe("helpers", () => {
  it("discovers boards from apply URLs", () => {
    expect(boardFromUrl("https://boards.greenhouse.io/stripe/jobs/123")).toEqual({ ats: "greenhouse", token: "stripe" });
    expect(boardFromUrl("https://job-boards.greenhouse.io/databricks/jobs/9")).toEqual({ ats: "greenhouse", token: "databricks" });
    expect(boardFromUrl("https://jobs.lever.co/meesho/abc")).toEqual({ ats: "lever", token: "meesho" });
    expect(boardFromUrl("https://jobs.ashbyhq.com/sarvam/xyz")).toEqual({ ats: "ashby", token: "sarvam" });
    expect(boardFromUrl("https://www.linkedin.com/jobs/view/1")).toBeNull();
  });
  it("reads seniority from titles", () => {
    expect(seniorityFromTitle("SDE 2 Infra")).toBe("mid");
    expect(seniorityFromTitle("Senior Software Engineer")).toBe("senior");
    expect(seniorityFromTitle("Staff Engineer")).toBe("lead");
    expect(seniorityFromTitle("Product Manager")).toBeNull();
    expect(seniorityFromTitle("Engineering Manager")).toBe("lead");
    expect(seniorityFromTitle("Software Engineering Intern")).toBe("intern");
    expect(seniorityFromTitle("Associate Software Engineer")).toBe("entry");
  });
  it("turns escaped HTML into text", () => {
    expect(htmlToText("&lt;p&gt;Build &amp; ship&lt;/p&gt;&lt;ul&gt;&lt;li&gt;React&lt;/li&gt;&lt;/ul&gt;")).toBe("Build & ship\n• React");
  });
  it("keeps sales and finance roles out of a software engineer's feed", () => {
    const se = ["Software Engineer", "Full Stack Developer"];
    expect(titleFits("Backend Engineer (Java)", se)).toBe(true);
    expect(titleFits("SDE 2 Infra", se)).toBe(true);
    expect(titleFits("Sales Engineer", se)).toBe(false);
    expect(titleFits("Senior Manager – Business Finance", se)).toBe(false);
    expect(titleFits("Data Analyst", ["Data Analyst"])).toBe(true);
    expect(titleFits("Chef", ["Pastry Chef"])).toBe(true);
  });
});

describe("match score (BUILD.md §9.4)", () => {
  const profile: MatchProfile = {
    skills: ["React", "Node.js", "PostgreSQL", "JavaScript"], years: 1, seniority: "entry", countries: ["IN"], cities: ["Bengaluru"],
    remotePref: ["onsite", "hybrid", "remote"], openToRelocate: false, needsVisa: false, employmentTypes: ["full_time", "intern"],
    salaryMin: 600000, salaryCurrency: "INR", targetTitles: ["Software Engineer", "Full Stack Developer"], graduationYear: 2025, branch: "Computer Science", degree: "B.Tech", cgpa: 8.1,
  };
  const job = (over: Partial<MatchJob> = {}): MatchJob => ({
    id: "j", title: "Full Stack Developer", country: "IN", city: "Bengaluru", remote: "onsite", employment_type: "full_time", seniority: null,
    years_min: null, years_max: null, salary_min: 800000, salary_max: 1200000, salary_currency: "INR", skills: ["React", "Node.js", "Docker"],
    req: { must_have_skills: ["React", "Node.js"], nice_to_have_skills: ["Docker", "AWS"], years_min: 0, years_max: 2 }, eligibility: null,
    verification: "unverified", posted_at: new Date().toISOString(), first_seen_at: null, similarity: 0.9, ...over,
  });

  it("components add up exactly to the score", () => {
    for (const j of [job(), job({ similarity: null, req: null }), job({ salary_max: 300000, city: "Pune", remote: "hybrid" }), job({ title: "Senior Software Engineer", req: { years_min: 3 } })]) {
      const r = scoreMatch(profile, j);
      if ("excluded" in r) continue;
      expect(r.breakdown.components.reduce((s, c) => s + c.points, 0)).toBe(r.score);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
    }
  });

  it("explains skills: matched, missing must-haves, missing nice-to-haves", () => {
    const r = scoreMatch(profile, job());
    if ("excluded" in r) throw new Error("excluded");
    expect(r.breakdown.matched_skills).toEqual(["React", "Node.js"]);
    expect(r.breakdown.missing_must_haves).toEqual([]);
    expect(r.breakdown.missing_nice).toEqual(["Docker", "AWS"]);
    expect(r.score).toBeGreaterThan(70);
  });

  it("applies hard filters", () => {
    expect(scoreMatch(profile, job({ country: "US", city: "Austin" }))).toEqual({ excluded: "location" });
    expect(scoreMatch(profile, job({ title: "Account Executive" }))).toEqual({ excluded: "role" });
    expect(scoreMatch(profile, job({ title: "Staff Software Engineer" }))).toEqual({ excluded: "too_senior" });
    expect(scoreMatch(profile, job({ verification: "likely_scam" }))).toEqual({ excluded: "likely_scam" });
    expect(scoreMatch(profile, job({ employment_type: "contract" }))).toEqual({ excluded: "employment_type" });
    expect(scoreMatch(profile, job({ eligibility: { batches: [2026] } }))).toEqual({ excluded: "batch" });
    expect(scoreMatch(profile, job({ eligibility: { min_cgpa: 8.5 } }))).toEqual({ excluded: "cgpa" });
    expect("score" in scoreMatch(profile, job({ country: null, city: null, remote: "remote" }))).toBe(true);
  });

  it("allocates integer points that sum to the rounded total", () => {
    expect(allocatePoints([33.3, 33.3, 33.4])).toEqual({ points: [33, 33, 34], total: 100 });
    expect(allocatePoints([12.6, 8.6, 7.5, 5, 5, 2.4]).points.reduce((a, b) => a + b, 0)).toBe(41);
  });
});

describe("query planner", () => {
  it("merges the same (title, country, place) across users, most-wanted first", () => {
    const q = planQueries(
      [
        { target_titles: ["Software Engineer"], countries: ["IN"], cities: ["Bengaluru"], remote_pref: ["remote"] },
        { target_titles: ["software engineer", "Data Analyst"], countries: ["IN"], cities: ["Bengaluru"], remote_pref: ["onsite"] },
      ],
      10,
    );
    expect(q[0]).toMatchObject({ title: "Software Engineer", city: "Bengaluru", users: 2 });
    expect(q.find((x) => x.remote)?.users).toBe(1);
    expect(q).toHaveLength(3);
    expect(remainingCalls(500, 498)).toBe(2);
    expect(remainingCalls(500, 900)).toBe(0);
  });
});

describe("feed quality fixes (D-013)", () => {
  it("drops remote jobs aimed at other regions, keeps India/APAC/worldwide ones", () => {
    const keep = (raw: string, title: string) => isRelevantLocation(parseLocation(raw), raw, ["IN"], title);
    expect(keep("Remote", "Forward Deployed Engineer - MENA")).toBe(false);
    expect(keep("Remote - EMEA", "Backend Engineer")).toBe(false);
    expect(keep("Remote (US only)", "SRE")).toBe(false);
    expect(keep("Remote", "Backend Engineer")).toBe(true);
    expect(keep("Remote, APAC", "Backend Engineer")).toBe(true);
    expect(keep("Remote - India", "Backend Engineer (EMEA customers)")).toBe(true);
  });

  const mid: MatchProfile = {
    skills: ["TypeScript", "Python"], years: 3, seniority: "mid", countries: ["IN"], cities: [], remotePref: ["remote"], openToRelocate: false,
    needsVisa: false, employmentTypes: [], salaryMin: null, salaryCurrency: null, targetTitles: ["Software Engineer"], graduationYear: null, branch: null, degree: null, cgpa: null,
  };
  const base: MatchJob = {
    id: "x", title: "Software Engineer", country: null, city: null, remote: "remote", employment_type: null, seniority: null, years_min: null, years_max: null,
    salary_min: null, salary_max: null, salary_currency: null, skills: ["TypeScript", "Python"], req: null, eligibility: null, verification: "unverified",
    posted_at: new Date().toISOString(), first_seen_at: null, similarity: 0.85,
  };

  it("hides roles two levels above the person", () => {
    expect(scoreMatch(mid, { ...base, title: "Senior Engineering Manager, Backend" })).toEqual({ excluded: "too_senior" });
    expect("score" in scoreMatch(mid, { ...base, title: "Senior Software Engineer" })).toBe(true);
  });

  it("doesn't give full skills credit when a job lists only two detectable skills", () => {
    const r = scoreMatch(mid, base);
    if ("excluded" in r) throw new Error("excluded");
    const skills = r.breakdown.components.find((c) => c.key === "skills")!;
    expect(skills.value).toBe(0.75);
    const extracted = scoreMatch(mid, { ...base, req: { must_have_skills: ["TypeScript", "Python"] } });
    if ("excluded" in extracted) throw new Error("excluded");
    expect(extracted.breakdown.components.find((c) => c.key === "skills")!.value).toBe(1);
  });
});

describe("AI output list trimming", () => {
  it("trims arrays longer than the schema allows, at any depth", async () => {
    const { z } = await import("zod");
    const { trimArraysToSchema } = await import("@/lib/ai/json-schema");
    const schema = z.object({ a: z.array(z.string()).max(2), nested: z.object({ b: z.array(z.number()).max(1) }), c: z.array(z.string()) });
    const trimmed = trimArraysToSchema({ a: ["1", "2", "3"], nested: { b: [1, 2] }, c: ["x", "y", "z"] }, schema);
    expect(trimmed).toEqual({ a: ["1", "2"], nested: { b: [1] }, c: ["x", "y", "z"] });
    expect(schema.safeParse(trimmed).success).toBe(true);
  });
});
