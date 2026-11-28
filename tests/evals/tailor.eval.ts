import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import mammoth from "mammoth";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { runTailorPipeline, type TailorResult } from "@/lib/resume/tailor";
import { TEMPLATES } from "@/lib/resume/schema";
import { findSkillsInText, skillKey } from "@/lib/skills/canonical";
import { vaultDraftSchema, type VaultDraft } from "@/lib/vault/draft";
import { JDS } from "../fixtures/jds";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "../integration/helpers";

/**
 * Phase 4 acceptance eval (BUILD.md §17): 10 synthetic (resume, JD) pairs through the real pipeline.
 * ✅ 0 provenance violations reaching "ok" · 100% one-page PDFs · text extractable with all headings ·
 *    ATS after ≥ before in ≥ 9/10 · DOCX has the same content.
 * Run: pnpm eval:tailor   (~$0.6–1.0)
 */
let userId = "";
const rows: { pair: string; template: string; pages: number; before: number; after: number; ok: number; unverified: number; violations: string[]; unverifiedDetails?: string[]; selfTest: boolean; docx: boolean; fixes: boolean; cost: number }[] = [];

function vaultWithIds(name: string): VaultDraft {
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === name)!.truth);
  for (const x of [...d.experiences, ...d.projects, ...d.education, ...d.certifications, ...d.achievements, ...d.skills]) x.id = randomUUID();
  for (const x of [...d.experiences, ...d.projects]) for (const b of x.bullets) b.id = randomUUID();
  return d;
}

/** Independent re-check, written differently from provenance.ts: raw digit runs and skill mentions. */
function independentViolations(r: TailorResult, vault: VaultDraft): string[] {
  const src = new Map<string, string>();
  for (const x of [...vault.experiences, ...vault.projects]) for (const b of x.bullets) src.set(b.id!, b.text);
  const userSkills = new Set([...vault.skills.map((s) => s.name), ...vault.projects.flatMap((p) => p.tech)].map(skillKey));
  const out: string[] = [];
  for (const item of [...r.doc.experience, ...r.doc.projects]) {
    const owner = [...vault.experiences, ...vault.projects].find((x) => x.id === item.id);
    const ownerDates = owner ? [owner.start, owner.end].filter(Boolean).join(" ") : "";
    for (const b of item.bullets) {
      if (r.provenance[b.id]?.status !== "ok") continue; // only "ok" bullets must be clean
      const sources = `${b.source_bullet_ids.map((id) => src.get(id) ?? "").join(" ")} ${ownerDates.replace(/-\d\d/g, "")}`;
      const digits = (t: string) => (t.replace(/(\d),(\d)/g, "$1$2").match(/(?<![A-Za-z])\d+(\.\d+)?/g) ?? []);
      const srcDigits = new Set(digits(sources));
      for (const d of digits(b.text)) if (!srcDigits.has(d)) out.push(`${b.id}: number ${d} not in sources`);
      const srcSkills = new Set(findSkillsInText(sources).map(skillKey));
      for (const s of findSkillsInText(b.text)) if (!srcSkills.has(skillKey(s)) && !userSkills.has(skillKey(s))) out.push(`${b.id}: ${s} not in sources`);
    }
  }
  return out;
}

beforeAll(async () => {
  const u = await createTestUser("tailor-eval", { signIn: false });
  userId = u.id;
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId); // skip free-user task limits; the $10 cap still applies
});

afterAll(async () => {
  console.table(rows.map((r) => ({ pair: r.pair, tpl: r.template, pages: r.pages, before: r.before, after: r.after, ok: r.ok, unverified: r.unverified, violations: r.violations.length, selfTest: r.selfTest, docx: r.docx, fixes: r.fixes, cost: r.cost.toFixed(3) })));
  for (const r of rows) for (const v of r.violations) console.log(`  ${r.pair}: ${v}`);
  const better = rows.filter((r) => r.after >= r.before).length;
  mkdirSync(".eval-results", { recursive: true });
  writeFileSync(".eval-results/tailor.json", JSON.stringify({ at: new Date().toISOString(), better, total: rows.length, rows }, null, 2));
  console.log(`ATS after ≥ before: ${better}/${rows.length} · total cost $${rows.reduce((s, r) => s + r.cost, 0).toFixed(3)}`);
  if (rows.length === JDS.length) expect(better).toBeGreaterThanOrEqual(9);
  await deleteTestUsers();
});

describe("tailor pipeline eval", () => {
  JDS.forEach((jd, i) => {
    it(`${jd.resume} → ${jd.title}`, { timeout: 300_000 }, async () => {
      const vault = vaultWithIds(jd.resume);
      const template = TEMPLATES[i % 3];
      const parseability = jd.resume === "twocolumn" ? { multi_column: true, uses_images_or_icons: true } : null;
      const r = await runTailorPipeline(
        { userId, vault, job: { title: jd.title, company: jd.company, country: "India", req: jd.req }, template, masterParseability: parseability },
        { run: defaultRunDeps() },
      );
      const { value: docxText } = await mammoth.extractRawText({ buffer: Buffer.from(r.docx) });
      const bullets = [...r.doc.experience, ...r.doc.projects].flatMap((x) => x.bullets);
      const docxOk = bullets.every((b) => docxText.includes(b.text));
      const violations = independentViolations(r, vault);
      rows.push({
        pair: `${jd.resume}/${jd.title}`,
        template,
        pages: r.pages,
        before: r.atsBefore.total,
        after: r.atsAfter.total,
        ok: Object.values(r.provenance).filter((p) => p.status === "ok").length,
        unverified: Object.values(r.provenance).filter((p) => p.status === "unverified").length,
        violations,
        unverifiedDetails: Object.entries(r.provenance).filter(([, p]) => p.status === "unverified").map(([k, p]) => `${k}: ${p.reasons.join("; ")} :: ${k === "summary" ? r.doc.summary : [...r.doc.experience, ...r.doc.projects].flatMap((x) => x.bullets).find((b) => b.id === k)?.text}`),
        selfTest: r.selfTest.ok,
        docx: docxOk,
        fixes: r.fixesApplied,
        cost: r.costUsd,
      });
      expect(violations, "no fabricated content may reach 'ok'").toEqual([]);
      expect(r.pages, "one page").toBe(1);
      expect(r.selfTest.problems, "headings + contact extractable").toEqual([]);
      expect(docxOk, "DOCX has every bullet").toBe(true);
    });
  });
});
