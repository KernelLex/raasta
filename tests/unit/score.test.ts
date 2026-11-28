import { describe, expect, it } from "vitest";
import { careerFitInput, groundCareerFit, type CareerFit } from "@/lib/ai/tasks/career-fit";
import { groundPulse, pulseKey, type MarketPulse } from "@/lib/ai/tasks/market-pulse";
import { rubricInput } from "@/lib/ai/tasks/resume-score-rubric";
import { defaultPreferences, formatSalary, preferencesSchema } from "@/lib/preferences/schema";
import { rubricHash, scoreResume, type ParseabilityFlags, type Rubric } from "@/lib/scoring/resume-score";
import { emptyDraft, vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const drafts = FIXTURES.map((f) => ({ name: f.name, draft: vaultDraftSchema.parse(f.truth) }));
const twoColumn: ParseabilityFlags = { text_extractable: true, multi_column: true, uses_tables: false, uses_images_or_icons: true, contact_in_header_footer: true, nonstandard_section_names: ["My Journey"], file_size_bytes: 3 * 1024 * 1024 };
const rubric: Rubric = {
  specificity: { score: 4, reason: "Mostly concrete." },
  achievement: { score: 3, reason: "Some duties." },
  voice: { score: 5, reason: "Clean." },
  fixes: [{ ref: "E1.2", issue: "duty", fix: "Say what changed because of this work." }],
};
const demand = ["Python", "SQL", "Docker", "Kubernetes", "AWS", "React", "TypeScript", "Git", "Linux", "REST APIs"];

describe("scoreResume (BUILD.md §11.1)", () => {
  it("is reproducible: same inputs, same score and fixes", () => {
    for (const { draft } of drafts) {
      const a = scoreResume({ draft, parseability: twoColumn, demandSkills: demand, rubric });
      const b = scoreResume({ draft: structuredClone(draft), parseability: { ...twoColumn }, demandSkills: [...demand], rubric: structuredClone(rubric) });
      expect(b).toEqual(a);
    }
  });

  it("gives a fix for every lost point (pending parts aren't deductions)", () => {
    const flagsVariants: (ParseabilityFlags | null)[] = [null, twoColumn, { text_extractable: false }];
    for (const { name, draft } of [...drafts, { name: "empty", draft: emptyDraft() }]) {
      for (const flags of flagsVariants) {
        const s = scoreResume({ draft, parseability: flags, demandSkills: demand, rubric });
        for (const part of s.parts) {
          if (part.pending && part.lines.length === 0) continue;
          if (part.earned < part.max - 0.01) {
            expect(s.fixes.some((f) => f.part === part.key), `${name}/${part.key} lost points without a fix`).toBe(true);
          }
        }
        for (const f of s.fixes) expect(f.message.length).toBeGreaterThan(10);
      }
    }
  });

  it("totals the parts and stays within 0–100", () => {
    for (const { draft } of drafts) {
      const s = scoreResume({ draft, parseability: twoColumn, demandSkills: demand, rubric });
      expect(s.total).toBe(Math.round(s.parts.reduce((x, p) => x + p.earned, 0)));
      expect(s.total).toBeGreaterThanOrEqual(0);
      expect(s.total).toBeLessThanOrEqual(100);
    }
  });

  it("takes points off for a two-column, icon-heavy file and says why", () => {
    const d = drafts[0].draft;
    const clean = scoreResume({ draft: d, parseability: null, demandSkills: demand, rubric });
    const fancy = scoreResume({ draft: d, parseability: twoColumn, demandSkills: demand, rubric });
    expect(fancy.parts[0].earned).toBeLessThan(clean.parts[0].earned);
    expect(fancy.fixes.map((f) => f.message).join(" ")).toMatch(/columns/);
    expect(fancy.fixes.map((f) => f.message).join(" ")).toMatch(/My Journey/);
  });

  it("marks writing and relevance as pending (not penalised with a fix) until data exists", () => {
    const s = scoreResume({ draft: drafts[2].draft, parseability: null, demandSkills: null, rubric: null });
    expect(s.parts.find((p) => p.key === "relevance")?.pending).toBeTruthy();
    expect(s.parts.find((p) => p.key === "writing")?.pending).toBeTruthy();
    expect(s.fixes.some((f) => f.part === "relevance")).toBe(false);
  });

  it("names the specific bullet that lacks a number, honestly", () => {
    const d = vaultDraftSchema.parse({ basics: {}, experiences: [{ company: "Vera Enterprises", title: "Intern", bullets: [{ text: "Built a data pipeline for weekly sales reports in Python" }, { text: "Handled support tickets for the analytics team every week" }] }] });
    const s = scoreResume({ draft: d, parseability: null, demandSkills: null, rubric: null });
    expect(s.fixes.map((f) => f.message)).toContain("Point 1 under Vera Enterprises has no measurable outcome. Add a number if you have one.");
  });

  it("only re-runs the AI rubric when the scored text changes", () => {
    const d = drafts[2].draft;
    const changedPhone = { ...d, basics: { ...d.basics, phone: "+91 00000 00000" } };
    const changedBullet = structuredClone(d);
    changedBullet.experiences[0].bullets[0].text += " Extra.";
    expect(rubricHash(changedPhone)).toBe(rubricHash(d));
    expect(rubricHash(changedBullet)).not.toBe(rubricHash(d));
  });
});

describe("AI inputs carry no contact details (BUILD.md §8.4)", () => {
  it("rubric and career fit never see email or phone", () => {
    const d = drafts[2].draft;
    const prefs = { ...defaultPreferences(), target_titles: ["Backend Engineer"] };
    for (const text of [rubricInput(d), careerFitInput(d, prefs, [])]) {
      expect(text).not.toContain(d.basics.email);
      expect(text).not.toContain(d.basics.phone);
    }
  });
});

describe("grounding research (BUILD.md §13: links only from search results)", () => {
  const sources = [{ url: "https://real.example/report", title: "Report" }];
  const pulse: MarketPulse = {
    summary: "Steady hiring.",
    hiring_trend: "steady",
    top_skills: [{ skill: "SQL", source_url: "https://real.example/report" }, { skill: "Go", source_url: "https://made-up.example" }],
    typical_pay: { text: "6–12 LPA", source_url: "https://made-up.example/pay" },
    citations: [{ url: "https://real.example/report", title: "Report" }, { url: "https://made-up.example", title: "Fake" }],
  };

  it("drops URLs that didn't come from web search, and pay without a real source", () => {
    const g = groundPulse(pulse, sources);
    expect(g.citations.map((c) => c.url)).toEqual(["https://real.example/report"]);
    expect(g.typical_pay).toEqual({ text: "", source_url: "" });
    expect(g.top_skills[1]).toEqual({ skill: "Go", source_url: "" });
  });

  it("career fit pay must cite a pulse source", () => {
    const fit: CareerFit = {
      roles: [
        { title: "A", seniority: "entry", likelihood: "high", why: "x", gaps: [], typical_pay: { text: "8 LPA", source_url: "https://real.example/report" } },
        { title: "B", seniority: "entry", likelihood: "low", why: "x", gaps: [], typical_pay: { text: "50 LPA", source_url: "https://invented.example" } },
      ],
      next_step: "Go.",
    };
    const g = groundCareerFit(fit, [{ pulse: groundPulse(pulse, sources) }]);
    expect(g.roles[0].typical_pay.text).toBe("8 LPA");
    expect(g.roles[1].typical_pay).toEqual({ text: "", source_url: "" });
  });

  it("pulse cache keys only contain role and country", () => {
    expect(pulseKey("  Software   Engineer ", "in")).toBe("software engineer|IN");
  });
});

describe("preferences", () => {
  it("validates and formats pay the Indian way", () => {
    expect(preferencesSchema.safeParse({ ...defaultPreferences(), target_titles: [] }).success).toBe(false);
    expect(preferencesSchema.safeParse({ ...defaultPreferences(), target_titles: ["Software Engineer"], cgpa: 8.4 }).success).toBe(true);
    expect(formatSalary(1_200_000, "INR")).toBe("12 LPA");
    expect(formatSalary(750_000, "INR")).toBe("7.5 LPA");
    expect(formatSalary(120000, "USD")).toBe("USD 120,000 a year");
  });
});
