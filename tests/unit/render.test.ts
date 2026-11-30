import mammoth from "mammoth";
import { describe, expect, it } from "vitest";
import { masterResume, resumeToText } from "@/lib/resume/master";
import { pageCount, renderDocx, renderPdf, selfTestPdf } from "@/lib/resume/render";
import { TEMPLATES } from "@/lib/resume/schema";
import { pdfSafe } from "@/lib/resume/templates";
import { atsScore } from "@/lib/scoring/ats-score";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const withIds = (name: string) => {
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === name)!.truth);
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = id();
    for (const b of x.bullets) b.id = id();
  }
  return d;
};

describe("PDF + DOCX rendering (BUILD.md §10.2)", () => {
  for (const template of TEMPLATES) {
    it(`${template}: one page, every heading and contact detail extractable in order`, async () => {
      const doc = masterResume(withIds("midlevel"));
      const pdf = await renderPdf(doc, template);
      expect(await pageCount(pdf)).toBe(1);
      const test = await selfTestPdf(pdf, doc);
      expect(test.problems).toEqual([]);
    }, 30_000);
  }

  it("DOCX carries the same content", async () => {
    const doc = masterResume(withIds("midlevel"));
    const docx = await renderDocx(doc, "classic");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(docx) });
    for (const b of doc.experience.flatMap((e) => e.bullets)) expect(value).toContain(b.text);
    for (const h of ["Summary", "Experience", "Education", "Skills"]) expect(value).toContain(h);
    expect(value).toContain(doc.basics.email!);
  }, 30_000);

  it("freshers get Education and Projects first", () => {
    const doc = masterResume(withIds("fresher"));
    expect(doc.section_order.slice(0, 3)).toEqual(["summary", "education", "projects"]);
  });

  it("keeps text safe for standard PDF fonts", () => {
    expect(pdfSafe("Saved ₹4 lakh → faster")).toBe("Saved INR 4 lakh -> faster");
    expect(pdfSafe("Café – “quoted” • ok")).toBe("Café – “quoted” • ok");
  });

  it("plain text has every section and bullet ids", () => {
    const doc = masterResume(withIds("intern"));
    const t = resumeToText(doc, { includeContact: false });
    expect(t).not.toContain(doc.basics.email!);
    expect(t).toMatch(/EXPERIENCE[\s\S]*PROJECTS[\s\S]*SKILLS/);
  });
});

describe("JD ATS score (BUILD.md §11.2)", () => {
  const doc = masterResume(withIds("midlevel"));
  const job = { title: "Backend Engineer", req: { must_have_skills: ["Go", "PostgreSQL", "Kubernetes", "Rust"], nice_to_have_skills: ["Kafka", "Terraform"], years_min: 3, years_max: 6 } };

  it("scores coverage, title, experience, placement and parseability", () => {
    const r = atsScore(doc, job, { vaultSkills: doc.skills.flatMap((g) => g.items) });
    const part = (k: string) => r.parts.find((p) => p.key === k)!.earned;
    expect(part("must")).toBe(26.3); // 3 of 4
    expect(part("nice")).toBe(5); // Kafka yes, Terraform no
    expect(part("experience")).toBe(10);
    expect(part("parseability")).toBe(15);
    expect(part("title")).toBeGreaterThanOrEqual(5);
    expect(r.coverage.covered).toEqual(expect.arrayContaining(["Go", "PostgreSQL", "Kubernetes", "Apache Kafka"]));
    expect(r.coverage.gaps).toEqual(expect.arrayContaining(["Rust", "Terraform"]));
    expect(r.total).toBe(Math.round(r.parts.reduce((s, p) => s + p.earned, 0)));
  });

  it("a focused resume scores higher than the full master resume with the same skills", () => {
    // Same skills section; the tailored one keeps only the point that shows what this job wants.
    const shows = { id: "bx", text: "Built Go services on PostgreSQL, deployed on Kubernetes.", source_bullet_ids: [] };
    const master = { ...doc, experience: doc.experience.map((e, i) => (i === 0 ? { ...e, bullets: [shows, ...e.bullets] } : e)) };
    const focused = { ...doc, experience: [{ ...doc.experience[0], bullets: [shows] }], projects: [] };
    const full = atsScore(master, job);
    const tailored = atsScore(focused, job);
    const part = (r: typeof full, k: string) => r.parts.find((p) => p.key === k)!.earned;
    expect(part(tailored, "focus")).toBeGreaterThan(part(full, "focus"));
    expect(part(tailored, "must")).toBe(part(full, "must")); // same skills section
  });

  it("an uploaded two-column file scores lower on parseability than our templates", () => {
    const ours = atsScore(doc, job).parts.find((p) => p.key === "parseability")!.earned;
    const theirs = atsScore(doc, job, { parseability: { multi_column: true, uses_images_or_icons: true } }).parts.find((p) => p.key === "parseability")!.earned;
    expect(theirs).toBeLessThan(ours);
  });
});
