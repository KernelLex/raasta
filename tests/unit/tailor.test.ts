import { describe, expect, it } from "vitest";
import { buildIdMap, tailorUserMessage, vaultForPrompt, type TailorOutput } from "@/lib/ai/tasks/tailor";
import { assembleDoc, deterministicTrimStep, docToPromptJson } from "@/lib/resume/assemble";
import { diffLines, lineDiff } from "@/lib/resume/diff";
import { masterResume } from "@/lib/resume/master";
import { checkProvenance } from "@/lib/resume/provenance";
import { selectCandidates } from "@/lib/resume/select";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function vault(name: string) {
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === name)!.truth);
  let n = 0;
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = id(++n);
    for (const b of x.bullets) b.id = id(++n);
  }
  return d;
}

describe("short ids and prompt input", () => {
  it("maps vault ids to E1/E1.B2/P1.B1 and back, and leaves contact details out of the prompt", () => {
    const d = vault("midlevel");
    const ids = buildIdMap(d);
    expect(ids.toShort.get(d.experiences[0].id!)).toBe("E1");
    expect(ids.toShort.get(d.experiences[0].bullets[1].id!)).toBe("E1.B2");
    expect(ids.toReal.get("E2.B1")).toBe(d.experiences[1].bullets[0].id);
    const text = vaultForPrompt(d, ids);
    expect(text).not.toContain(d.basics.email);
    expect(text).not.toContain(d.basics.phone);
    expect(text).toContain("E1.B1: Led a team of 4 engineers");
  });

  it("wraps job requirements as untrusted data", () => {
    const d = vault("intern");
    const msg = tailorUserMessage({ title: "Dev", company: "X", country: "IN", req: { must_have_skills: ["Java"] } }, { experiences: [{ id: d.experiences[0].id!, maxBullets: 3 }], projects: [] }, buildIdMap(d), "one page");
    expect(msg).toContain('<untrusted_content source="job_requirements">');
    expect(msg).toContain("E1 max_bullets=3");
  });
});

describe("assembleDoc", () => {
  const d = vault("midlevel");
  const ids = buildIdMap(d);
  const sel = selectCandidates(d, { title: "Backend Engineer", req: { must_have_skills: ["Go", "Kubernetes"] } });

  it("takes headers from the vault, maps short source ids back, caps bullets", () => {
    const out: TailorOutput = {
      summary: "Backend engineer.",
      skills: [{ group: "Languages", items: ["Go"] }],
      experience: [
        { id: "E1", bullets: [{ text: "Cut failed refunds by 35% by rebuilding the refunds service in Go.", source_bullet_ids: ["E1.B1"] }] },
        { id: "E2", bullets: [] },
      ],
      projects: [],
      keyword_coverage: [],
      missing_requirements: [],
    };
    const doc = assembleDoc(out, d, sel, ids);
    expect(doc.experience[0]).toMatchObject({ company: "Kestrel Payments", title: "Senior Software Engineer", end: "Present" });
    expect(doc.experience[0].bullets[0].source_bullet_ids).toEqual([d.experiences[0].bullets[0].id]);
    // E2 had no bullets in the output: falls back to vault bullets word for word.
    expect(doc.experience[1].bullets[0].text).toBe(d.experiences[1].bullets.find((b) => b.id === doc.experience[1].bullets[0].source_bullet_ids[0])!.text);
    expect(checkProvenance(doc, d).provenance[doc.experience[0].bullets[0].id].status).toBe("ok");
  });

  it("round-trips through the prompt JSON with short ids", () => {
    const json = JSON.parse(docToPromptJson(masterResume(d), ids));
    expect(json.experience[0].id).toBe("E1");
    expect(json.experience[0].bullets[0].source_bullet_ids).toEqual(["E1.B1"]);
  });
});

describe("selection and trimming", () => {
  it("keeps all roles, picks relevant projects and respects pin/exclude", () => {
    const d = vault("fresher");
    const sel = selectCandidates(d, { title: "Python Developer", req: { must_have_skills: ["Python"], nice_to_have_skills: ["Flask"] } });
    expect(sel.projects[0].id).toBe(d.projects[1].id); // Bus Route Planner (Python, Flask) ranks first
    const excluded = selectCandidates(d, { title: "Python Developer", req: null }, { excluded: [d.projects[0].id!] });
    expect(excluded.projects.map((p) => p.id)).not.toContain(d.projects[0].id);
    for (const p of sel.projects) expect(p.maxBullets).toBeGreaterThanOrEqual(1);
  });

  it("deterministic trim drops bullets first, never below one per item, then projects", () => {
    let doc = masterResume(vault("midlevel"));
    const total = () => [...doc.experience, ...doc.projects].reduce((s, x) => s + x.bullets.length, 0);
    const start = total();
    doc = deterministicTrimStep(doc)!;
    expect(total()).toBe(start - 1);
    for (let i = 0; i < 20; i++) doc = deterministicTrimStep(doc) ?? doc;
    expect(doc.experience.every((e) => e.bullets.length >= 1)).toBe(true);
  });
});

describe("version diff", () => {
  it("shows added and removed lines, ignoring bullet ids", () => {
    const a = diffLines("EXPERIENCE\n- [b1] Built X\n- [b2] Led Y");
    const b = diffLines("EXPERIENCE\n- [b1] Built X faster\n- [b3] Led Y");
    expect(lineDiff(a, b)).toEqual([
      { kind: "same", text: "EXPERIENCE" },
      { kind: "removed", text: "- Built X" },
      { kind: "added", text: "- Built X faster" },
      { kind: "same", text: "- Led Y" },
    ]);
  });
});
