import { z } from "zod";
import type { VaultDraft } from "@/lib/vault/draft";
import { vaultSkills } from "@/lib/vault/skills";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * tailor_resume, trim_to_one_page, apply_critique_fixes (BUILD.md §8.1, §8.5, §10.3).
 * All three return the same shape. Vault items use short ids (E1, E1.B2, P1.B1) to save tokens;
 * lib/resume/assemble.ts maps them back to real ids before the provenance check.
 */
const outBullet = z.object({ text: z.string(), source_bullet_ids: z.array(z.string()) });
export const tailorOutputSchema = z.object({
  summary: z.string(),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
  experience: z.array(z.object({ id: z.string(), bullets: z.array(outBullet) })),
  projects: z.array(z.object({ id: z.string(), tech: z.array(z.string()), bullets: z.array(outBullet) })),
  keyword_coverage: z.array(z.string()),
  missing_requirements: z.array(z.string()),
});
export type TailorOutput = z.infer<typeof tailorOutputSchema>;

// ── Short ids for the vault ─────────────────────────────
export type IdMap = { toShort: Map<string, string>; toReal: Map<string, string> };

export function buildIdMap(d: VaultDraft): IdMap {
  const toShort = new Map<string, string>();
  d.experiences.forEach((e, i) => {
    if (e.id) toShort.set(e.id, `E${i + 1}`);
    e.bullets.forEach((b, j) => b.id && toShort.set(b.id, `E${i + 1}.B${j + 1}`));
  });
  d.projects.forEach((p, i) => {
    if (p.id) toShort.set(p.id, `P${i + 1}`);
    p.bullets.forEach((b, j) => b.id && toShort.set(b.id, `P${i + 1}.B${j + 1}`));
  });
  return { toShort, toReal: new Map([...toShort].map(([real, short]) => [short, real])) };
}

/** The vault as the model sees it. Contact details are left out on purpose (not needed to tailor). */
export function vaultForPrompt(d: VaultDraft, ids: IdMap): string {
  const s = (id?: string) => (id ? (ids.toShort.get(id) ?? id) : "?");
  const lines: string[] = [];
  if (d.basics.headline) lines.push(`HEADLINE: ${d.basics.headline}`);
  if (d.basics.summary) lines.push(`EXISTING SUMMARY: ${d.basics.summary}`);
  for (const e of d.experiences) {
    lines.push(`\nEXPERIENCE ${s(e.id)} | ${e.title} at ${e.company} | ${e.start || "?"} – ${e.is_current ? "present" : e.end || "?"}`);
    for (const b of e.bullets) lines.push(`  ${s(b.id)}: ${b.text}`);
  }
  for (const p of d.projects) {
    lines.push(`\nPROJECT ${s(p.id)} | ${p.name} | tech: ${p.tech.join(", ") || "none listed"}`);
    for (const b of p.bullets) lines.push(`  ${s(b.id)}: ${b.text}`);
  }
  lines.push(`\nSKILLS: ${d.skills.map((x) => x.name).join(", ") || "none"}`);
  const reframe = vaultSkills(d).reframe;
  if (reframe.length) lines.push(`SHOWN IN EXPERIENCE (named in the bullets above, not yet on the skills list): ${reframe.join(", ")}`);
  for (const e of d.education) lines.push(`EDUCATION: ${[e.degree, e.field].filter(Boolean).join(" ")}, ${e.institution}${e.end ? ` (${e.end})` : ""}${e.grade ? `, ${e.grade}` : ""}`);
  for (const c of d.certifications) lines.push(`CERTIFICATION: ${c.name}${c.issuer ? `, ${c.issuer}` : ""}`);
  for (const a of d.achievements) lines.push(`ACHIEVEMENT: ${a.text}`);
  return lines.join("\n");
}

export const TAILOR_SYSTEM = `You tailor one resume for one job. Inputs: VAULT (the ONLY source of truth about the candidate),
REQUIREMENTS (parsed from the job), CANDIDATES (pre-ranked vault items to use), CONSTRAINTS (page budget, country rules).
HARD RULES
1. Every bullet you output must list source_bullet_ids from VAULT (e.g. "E1.B2") it is derived from, and only from the SAME item it sits under.
2. You may reword, merge, reorder, and foreground the job's keywords ONLY when the cited sources support them
   (alias mapping is fine, e.g. Postgres→PostgreSQL).
3. You must NOT add numbers, tools, technologies, employers, titles, dates, degrees, or outcomes absent from the cited sources.
   Keep every number exactly as the source states it.
4. Bullets: strong verb first (past tense; present tense for a current role), impact first, at most 28 words.
5. Summary: 2–3 lines, no first person, no clichés ("passionate", "hardworking", "go-getter"). Only facts from VAULT.
6. Skills: only VAULT skills, listed project tech, and SHOWN IN EXPERIENCE skills, grouped (e.g. Languages, Backend, Cloud & DevOps),
   most relevant to the job first. When the job asks for a SHOWN IN EXPERIENCE skill, list it and foreground it in the bullet that shows it.
7. Respect CONSTRAINTS: use only the CANDIDATES items, in the given order, with at most max_bullets bullets each.
   A project's tech may only list technologies from that project's tech in VAULT.
Return the JSON, plus keyword_coverage (job keywords your resume now covers) and missing_requirements
(requirements the candidate lacks — list them honestly, never fake them).
${UNTRUSTED_NOTE}`;

const system = (vault: string, extra = "") => `${TAILOR_SYSTEM}${extra}\n\nVAULT\n${vault}`;

export type TailorJob = { title: string; company: string; country: string | null; req: Record<string, unknown> | null };
export type Candidates = { experiences: { id: string; maxBullets: number }[]; projects: { id: string; maxBullets: number }[] };

export function tailorUserMessage(job: TailorJob, candidates: Candidates, ids: IdMap, constraints: string): string {
  const s = (id: string) => ids.toShort.get(id) ?? id;
  const req = job.req ?? {};
  return [
    `JOB: ${job.title} at ${job.company}${job.country ? ` (${job.country})` : ""}`,
    `REQUIREMENTS:\n${wrapUntrusted(JSON.stringify(req), "job_requirements")}`,
    `CANDIDATES (use only these, in this order):`,
    ...candidates.experiences.map((c) => `  ${s(c.id)} max_bullets=${c.maxBullets}`),
    ...candidates.projects.map((c) => `  ${s(c.id)} max_bullets=${c.maxBullets}`),
    `CONSTRAINTS: ${constraints}`,
  ].join("\n");
}

export function runTailor(vault: string, message: string, userId: string, deps: RunDeps) {
  return runAI({ task: "tailor_resume", userId, schema: tailorOutputSchema, request: { system: system(vault), cacheSystem: true, messages: [{ role: "user", content: message }] } }, deps);
}

export function runTrim(vault: string, currentJson: string, overflow: string, userId: string, deps: RunDeps) {
  return runAI(
    {
      task: "trim_to_one_page",
      userId,
      schema: tailorOutputSchema,
      request: {
        system: system(vault),
        cacheSystem: true,
        messages: [
          {
            role: "user",
            content: `This tailored resume is longer than one page (${overflow}). Make it fit on ONE page:
first drop the least relevant bullets (keep at least 1 per item), then shorten long bullets. Do not add anything new.
Keep source_bullet_ids exactly right. Same rules as before.\n\nCURRENT RESUME JSON:\n${currentJson}`,
          },
        ],
      },
    },
    deps,
  );
}

export function runApplyFixes(vault: string, currentJson: string, issues: string, userId: string, deps: RunDeps) {
  return runAI(
    {
      task: "apply_critique_fixes",
      userId,
      schema: tailorOutputSchema,
      request: {
        system: system(vault),
        cacheSystem: true,
        messages: [
          {
            role: "user",
            content: `A recruiter reviewed this tailored resume. Apply the fixes that are possible WITHOUT adding facts that aren't in VAULT.
Skip any fix that would need experience, tools or numbers the candidate doesn't have. Keep the same items, the same or fewer bullets,
and correct source_bullet_ids.\n\nISSUES:\n${issues}\n\nCURRENT RESUME JSON:\n${currentJson}`,
          },
        ],
      },
    },
    deps,
  );
}
