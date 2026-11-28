import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { draftFromParsed, parseResumeFile, unknownSkills, type ParseResult } from "@/lib/resume/parse";
import { CANONICAL_SKILLS, canonicalSkill } from "@/lib/skills/canonical";
import { normalizeUnknownSkills } from "@/lib/skills/normalize";
import { vaultDraftSchema, type VaultDraft } from "@/lib/vault/draft";
import { checkMissingInfo } from "@/lib/vault/missing-info";
import { FIXTURES, type Fixture } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "../integration/helpers";

/**
 * Phase 1 acceptance eval (BUILD.md §17): 5 synthetic fixtures parse into the right sections with
 * ZERO invented fields, parseability flags catch the two-column fixture, missing-info is correct.
 * Real Claude calls (~$0.03 per resume). Run: pnpm eval:parse
 */
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const digits = (s: string) => s.replace(/\D/g, "");
const url = (s: string) => norm(s.replace(/^https?:\/\//i, "").replace(/^www\./i, ""));

let userId = "";
const results: { name: string; checks: number; failures: string[]; invented: string[]; cost: number }[] = [];

beforeAll(async () => {
  const u = await createTestUser("eval", { signIn: false });
  userId = u.id;
  // Admin, so free-user task limits don't stop the eval (the $10 hard cap still applies).
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId);
});

afterAll(async () => {
  console.table(results.map((r) => ({ fixture: r.name, checks: r.checks, failures: r.failures.length, invented: r.invented.length, cost_usd: r.cost.toFixed(4) })));
  for (const r of results) for (const f of [...r.failures, ...r.invented]) console.log(`  ${r.name}: ${f}`);
  await deleteTestUsers();
});

function grade(f: Fixture, res: ParseResult, got: VaultDraft) {
  const truth = vaultDraftSchema.parse(f.truth);
  const source = norm(res.extracted.text);
  const failures: string[] = [];
  const invented: string[] = [];
  let checks = 0;
  const eq = (label: string, a: string, b: string, cmp: (x: string) => string = norm) => {
    checks++;
    if (cmp(a) !== cmp(b)) failures.push(`${label}: got "${a}", want "${b}"`);
  };
  const grounded = (label: string, v: string) => {
    if (!v.trim()) return;
    checks++;
    if (!source.includes(norm(v))) invented.push(`${label}: "${v}" is not in the resume`);
  };
  const skillGrounded = (label: string, name: string) => {
    checks++;
    const canon = CANONICAL_SKILLS.find((s) => s.name === (canonicalSkill(name) ?? name));
    const terms = canon ? [canon.name, ...canon.aliases] : [name];
    if (!terms.some((t) => norm(t) && source.includes(norm(t)))) invented.push(`${label}: skill "${name}" is not in the resume`);
  };

  // Basics
  eq("name", got.basics.full_name, truth.basics.full_name);
  eq("email", got.basics.email, truth.basics.email, (x) => x.toLowerCase());
  eq("phone", got.basics.phone, truth.basics.phone, digits);
  checks++;
  if (!norm(got.basics.location).includes(norm(truth.basics.location).slice(0, 6))) failures.push(`location: got "${got.basics.location}"`);
  if (truth.basics.headline) eq("headline", got.basics.headline, truth.basics.headline);
  for (const l of truth.basics.links) {
    checks++;
    if (!got.basics.links.some((g) => url(g.url) === url(l.url))) failures.push(`link missing: ${l.url}`);
  }
  for (const k of ["full_name", "email", "location", "headline", "summary"] as const) grounded(`basics.${k}`, got.basics[k]);
  if (got.basics.phone) {
    checks++;
    if (!source.includes(digits(got.basics.phone).slice(-10))) invented.push(`basics.phone: "${got.basics.phone}"`);
  }
  got.basics.links.forEach((l, i) => {
    checks++;
    if (!source.includes(url(l.url))) invented.push(`basics.links[${i}]: "${l.url}"`);
  });

  // Sections: counts
  for (const s of ["experiences", "projects", "education", "certifications", "achievements"] as const) {
    checks++;
    if (got[s].length !== truth[s].length) failures.push(`${s}: got ${got[s].length}, want ${truth[s].length}`);
  }

  truth.experiences.forEach((t, i) => {
    const g = got.experiences[i];
    if (!g) return;
    eq(`exp[${i}].company`, g.company, t.company);
    eq(`exp[${i}].title`, g.title, t.title);
    eq(`exp[${i}].start`, g.start, t.start, (x) => x);
    eq(`exp[${i}].end`, g.end, t.end, (x) => x);
    eq(`exp[${i}].is_current`, String(g.is_current), String(t.is_current), (x) => x);
    eq(`exp[${i}].bullets`, String(g.bullets.length), String(t.bullets.length), (x) => x);
    t.bullets.forEach((b, j) => g.bullets[j] && eq(`exp[${i}].bullet[${j}]`, g.bullets[j].text, b.text));
  });
  truth.projects.forEach((t, i) => {
    const g = got.projects[i];
    if (!g) return;
    eq(`proj[${i}].name`, g.name, t.name);
    eq(`proj[${i}].tech`, [...g.tech].sort().join(","), [...t.tech].sort().join(","), (x) => x);
    eq(`proj[${i}].start`, g.start, t.start, (x) => x);
    eq(`proj[${i}].end`, g.end, t.end, (x) => x);
    eq(`proj[${i}].bullets`, String(g.bullets.length), String(t.bullets.length), (x) => x);
    t.bullets.forEach((b, j) => g.bullets[j] && eq(`proj[${i}].bullet[${j}]`, g.bullets[j].text, b.text));
  });
  truth.education.forEach((t, i) => {
    const g = got.education[i];
    if (!g) return;
    eq(`edu[${i}].institution`, g.institution, t.institution);
    eq(`edu[${i}].degree`, g.degree, t.degree);
    eq(`edu[${i}].field`, g.field, t.field);
    eq(`edu[${i}].start`, g.start, t.start, (x) => x);
    eq(`edu[${i}].end`, g.end, t.end, (x) => x);
  });
  truth.certifications.forEach((t, i) => {
    const g = got.certifications[i];
    if (!g) return;
    eq(`cert[${i}].name`, g.name, t.name);
    eq(`cert[${i}].issuer`, g.issuer, t.issuer);
    eq(`cert[${i}].date`, g.date, t.date, (x) => x);
  });
  truth.achievements.forEach((t, i) => got.achievements[i] && eq(`ach[${i}].text`, got.achievements[i].text, t.text));

  // Zero invented fields: every text value must appear in the source file.
  got.experiences.forEach((e, i) => {
    for (const k of ["company", "title", "location", "employment_type"] as const) grounded(`exp[${i}].${k}`, e[k]);
    e.bullets.forEach((b, j) => grounded(`exp[${i}].bullet[${j}]`, b.text));
  });
  got.projects.forEach((p, i) => {
    for (const k of ["name", "url", "repo_url", "description"] as const) grounded(`proj[${i}].${k}`, p[k]);
    p.bullets.forEach((b, j) => grounded(`proj[${i}].bullet[${j}]`, b.text));
    p.tech.forEach((t) => skillGrounded(`proj[${i}].tech`, t));
  });
  got.education.forEach((e, i) => {
    for (const k of ["institution", "degree", "field", "grade", "details"] as const) grounded(`edu[${i}].${k}`, e[k]);
  });
  got.certifications.forEach((c, i) => {
    for (const k of ["name", "issuer", "url"] as const) grounded(`cert[${i}].${k}`, c[k]);
  });
  got.achievements.forEach((a, i) => grounded(`ach[${i}].text`, a.text));
  // Dates must either be right or empty; never made up.
  for (const [label, d] of [
    ...got.experiences.flatMap((e, i) => [[`exp[${i}].start`, e.start], [`exp[${i}].end`, e.end]] as const),
    ...got.achievements.map((a, i) => [`ach[${i}].date`, a.date] as const),
  ]) {
    if (d) {
      checks++;
      if (!source.includes(norm(d.slice(0, 4)))) invented.push(`${label}: year ${d} is not in the resume`);
    }
  }

  // Skills: all true skills found, nothing invented.
  for (const s of truth.skills) {
    checks++;
    if (!got.skills.some((g) => g.name === s.name)) failures.push(`skill missing: ${s.name}`);
  }
  got.skills.forEach((s) => skillGrounded("skills", s.name));

  // Parseability
  eq("multi_column", String(res.parseability.multi_column), String(f.layout === "two-column"), (x) => x);
  if (f.kind === "docx") eq("uses_tables", String(res.parseability.uses_tables), "true", (x) => x);

  // Missing info
  const missing = checkMissingInfo(got).items.map((m) => `${m.code}@${m.ref}`).sort();
  eq("missing_info", missing.join(" "), [...f.expectedMissing].sort().join(" "), (x) => x);

  return { checks, failures, invented };
}

describe("parse_resume eval", () => {
  for (const f of FIXTURES) {
    it(`${f.name}: correct sections, zero invented fields`, async () => {
      const bytes = new Uint8Array(readFileSync(path.resolve(__dirname, "../fixtures/resumes", f.file)));
      const res = await parseResumeFile({ bytes, kind: f.kind, fileName: f.file, userId }, defaultRunDeps());
      const skillMap = await normalizeUnknownSkills(unknownSkills(res.parsed), userId);
      const got = draftFromParsed(res.parsed, skillMap);
      const { checks, failures, invented } = grade(f, res, got);
      results.push({ name: f.name, checks, failures, invented, cost: res.costUsd });
      expect(invented, "invented fields").toEqual([]);
      expect(failures, "wrong fields").toEqual([]);
    });
  }
});
