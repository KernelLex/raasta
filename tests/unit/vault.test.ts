import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractResumeText } from "@/lib/resume/extract";
import { canonicalSkill, canonicalizeSkills, extractMetrics, findSkillsInText } from "@/lib/skills/canonical";
import { emptyDraft, formatPartialDate, partialDate, fromDbDate, mergeDrafts, toDbDate, vaultDraftSchema } from "@/lib/vault/draft";
import { checkMissingInfo } from "@/lib/vault/missing-info";
import { FIXTURES } from "../fixtures/resumes/truth";

const missingKeys = (d: Parameters<typeof checkMissingInfo>[0]) => checkMissingInfo(d).items.map((m) => `${m.code}@${m.ref}`).sort();

describe("missing-info rules on each fixture's true data", () => {
  for (const f of FIXTURES) {
    it(`${f.name}: ${f.expectedMissing.join(", ") || "nothing missing"}`, () => {
      expect(missingKeys(vaultDraftSchema.parse(f.truth))).toEqual([...f.expectedMissing].sort());
    });
  }

  it("flags every basic gap on an empty vault, high severity first", () => {
    const r = checkMissingInfo(emptyDraft());
    expect(r.items.map((m) => m.code)).toEqual(["missing_email", "missing_phone", "missing_location", "no_skills", "missing_profile_link"]);
    expect(r.percent).toBe(0);
  });

  it("asks for numbers only when no bullet has one", () => {
    const d = vaultDraftSchema.parse({
      basics: {},
      experiences: [{ company: "A", title: "B", start: "2024", is_current: true, bullets: [{ text: "Did things" }, { text: "Did more things" }] }],
    });
    expect(checkMissingInfo(d).items.map((m) => m.code)).toContain("no_numbers_in_bullets");
  });

  it("uses item ids in paths once items are saved", () => {
    const id = "2b1c3f8e-0d7a-4c7e-9a39-1f1e1f1e1f1e";
    const d = vaultDraftSchema.parse({ basics: {}, experiences: [{ id, company: "A", title: "B", bullets: [] }] });
    const item = checkMissingInfo(d).items.find((m) => m.code === "role_missing_dates");
    expect(item?.path).toBe(`experiences.${id}.start_date`);
    expect(item?.anchor).toBe(`experience-${id}`);
  });
});

describe("fixture files", () => {
  for (const f of FIXTURES) {
    it(`${f.file}: text extracts and contains every true bullet`, async () => {
      const bytes = new Uint8Array(readFileSync(path.resolve(__dirname, "../fixtures/resumes", f.file)));
      const ex = await extractResumeText(bytes, f.kind);
      const flat = ex.text.replace(/\s+/g, " ");
      const d = vaultDraftSchema.parse(f.truth);
      expect(flat).toContain(d.basics.full_name);
      for (const b of [...d.experiences, ...d.projects].flatMap((x) => x.bullets)) {
        expect(flat.replace(/[^a-z0-9]/gi, "")).toContain(b.text.replace(/[^a-z0-9]/gi, ""));
      }
      if (f.kind === "docx") expect(ex.hasTables).toBe(true);
    });
  }
});

describe("skills", () => {
  it("canonicalises aliases", () => {
    expect(canonicalSkill("JS")).toBe("JavaScript");
    expect(canonicalSkill("postgres")).toBe("PostgreSQL");
    expect(canonicalSkill("k8s")).toBe("Kubernetes");
    expect(canonicalSkill("Node JS")).toBe("Node.js");
    expect(canonicalSkill("c++")).toBe("C++");
    expect(canonicalSkill("Underwater basket weaving")).toBeNull();
  });

  it("dedupes, keeps unknowns, and drops what the normaliser marks as not-a-skill", () => {
    const extra = new Map([["hardworking", ""]]);
    expect(canonicalizeSkills(["js", "JavaScript", "Hardworking", "Elixir"], extra)).toEqual(["JavaScript", "Elixir"]);
  });

  it("finds skills inside a bullet without false hits on short words", () => {
    expect(findSkillsInText("Built REST APIs in Spring Boot with Redis caching").sort()).toEqual(["REST APIs", "Redis", "Spring Boot"]);
    expect(findSkillsInText("Go to market with a CV and an OS upgrade")).toEqual([]);
    expect(findSkillsInText("Wrote C++ and C# services")).toEqual(expect.arrayContaining(["C++", "C#"]));
  });

  it("pulls numbers out of bullets", () => {
    expect(extractMetrics("Cut latency by 35% for 2 million users, saving ₹4 lakh and 3x faster")).toEqual(["35%", "2", "₹4 lakh", "3x"]);
  });
});

describe("partial dates", () => {
  it("never invents a month", () => {
    expect(toDbDate("2023")).toEqual({ date: "2023-01-01", precision: "year" });
    expect(fromDbDate("2023-01-01", "year")).toBe("2023");
    expect(toDbDate("2023-06")).toEqual({ date: "2023-06-01", precision: "month" });
    expect(fromDbDate("2023-06-01", "month")).toBe("2023-06");
    expect(formatPartialDate("2023-06")).toBe("Jun 2023");
    expect(partialDate.safeParse("June 2023").success).toBe(false);
    expect(partialDate.safeParse("2023-13").success).toBe(false);
  });
});

describe("mergeDrafts", () => {
  it("keeps existing items and ids, adds only new ones, fills only empty basics", () => {
    const id = "7d0c5a4e-1b2f-4f3a-9c8d-112233445566";
    const current = vaultDraftSchema.parse({
      basics: { full_name: "Asha", email: "" },
      experiences: [{ id, company: "Acme", title: "Intern", start: "2024", bullets: [{ text: "x" }] }],
      skills: [{ name: "Python" }],
    });
    const incoming = vaultDraftSchema.parse({
      basics: { full_name: "Asha R", email: "asha@example.com" },
      experiences: [
        { company: "acme", title: "intern", start: "2024", bullets: [] },
        { company: "Beta", title: "Dev", bullets: [] },
      ],
      skills: [{ name: "python" }, { name: "SQL" }],
    });
    const m = mergeDrafts(current, incoming);
    expect(m.basics.full_name).toBe("Asha");
    expect(m.basics.email).toBe("asha@example.com");
    expect(m.experiences.map((e) => e.company)).toEqual(["Acme", "Beta"]);
    expect(m.experiences[0].id).toBe(id);
    expect(m.skills.map((s) => s.name)).toEqual(["Python", "SQL"]);
  });
});
