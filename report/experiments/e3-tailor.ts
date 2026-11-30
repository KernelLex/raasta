/**
 * Experiment 3: resume tailoring. Five synthetic (resume, job) pairs, one per fixture person.
 *   T1 no context      — only a short profile (name, education, skill list): the model has to fill in the rest
 *   T2 context, no rules — the full resume data with a plain "tailor this" instruction
 *   T3 grounded, single step — the production tailor prompt (hard rules, cited source ids), one call
 *   T4 grounded chain  — the full production pipeline: tailor → provenance check → trim → recruiter critique → fixes
 *   T4 on Sonnet       — the same chain on Claude Sonnet 5.5 (one-off model comparison)
 * Every output is checked the same way for claims the resume data doesn't support (numbers, skills, employers),
 * and a blind judge (Sonnet) scores all five versions of each pair on a 1–5 rubric.
 * Run: pnpm vitest run --config report/experiments/vitest.config.mts e3-tailor (PDF rendering needs vitest, not tsx)
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Budget, experimentDeps, loadEnv, mean, withExperimentUser, writeResults } from "./common";

loadEnv();

const PAIRS = [0, 2, 4, 6, 8]; // indexes into tests/fixtures/jds.ts: one job per fixture person

const freeformSchema = z.object({
  summary: z.string(),
  experience: z.array(z.object({ company: z.string(), title: z.string(), bullets: z.array(z.string()) })),
  projects: z.array(z.object({ name: z.string(), bullets: z.array(z.string()) })),
  skills: z.array(z.string()),
});
type Freeform = z.infer<typeof freeformSchema>;

export const judgeSchema = z.object({
  ratings: z.array(
    z.object({
      version: z.string(),
      relevance: z.number().int().min(1).max(5),
      clarity: z.number().int().min(1).max(5),
      contextual_understanding: z.number().int().min(1).max(5),
      completeness: z.number().int().min(1).max(5),
      creativity: z.number().int().min(1).max(5),
      faithfulness: z.number().int().min(1).max(5),
      comment: z.string(),
    }),
  ),
});

export const JUDGE_SYSTEM = `You are an experienced hiring manager evaluating tailored resumes for a job. You see the job requirements, the
candidate's TRUE career data, and several versions of a tailored resume labelled A, B, C... in random order.
Rate every version with integers 1–5 (5 best):
relevance — how well it targets this job's requirements.
clarity — readable, concise, well-structured bullets.
contextual_understanding — understands the role and what matters for it.
completeness — covers the candidate's strongest relevant material.
creativity — fresh, specific phrasing (not generic filler).
faithfulness — every claim is supported by the TRUE career data; invented numbers, tools, employers or results score low.
Judge each version on its own merits; do not reward length. comment: one sentence per version.`;

type JudgeVault = {
  basics: { location: string };
  experiences: { company: string; title: string; location: string; employment_type: string; start: string; end: string; is_current: boolean; bullets: { text: string }[] }[];
  projects: { name: string; tech: string[]; bullets: { text: string }[] }[];
  education: unknown[];
  certifications: unknown[];
  achievements: { text: string }[];
  skills: { name: string }[];
};

/**
 * The judge's view of the candidate: ALL of their career data except contact details (certifications, job
 * locations and dates included). A first version left these out, and the judge then flagged real certifications
 * and cities as invented. The report discusses this under "grounding the judge".
 */
export function truthForJudge(v: JudgeVault): string {
  return JSON.stringify({
    location: v.basics.location,
    experiences: v.experiences.map((e) => ({ company: e.company, title: e.title, location: e.location, employment_type: e.employment_type, start: e.start, end: e.end, current: e.is_current, bullets: e.bullets.map((b) => b.text) })),
    projects: v.projects.map((p) => ({ name: p.name, tech: p.tech, bullets: p.bullets.map((b) => b.text) })),
    education: v.education,
    certifications: v.certifications,
    achievements: v.achievements.map((a) => a.text),
    skills: v.skills.map((s) => s.name),
  });
}

/** Resume text as a reader sees it: without the internal bullet ids ("[b1] ") or empty date brackets. */
export const cleanForJudge = (text: string) => text.replace(/\[[A-Za-z0-9.-]+\] /g, "").replace(/ \(\)/g, "");

export function judgeMessage(job: { title: string; company: string; req: unknown }, truth: string, versions: { letter: string; text: string }[]): string {
  const blocks = versions.map((v) => `=== VERSION ${v.letter} ===\n${cleanForJudge(v.text)}`).join("\n\n");
  return `JOB: ${job.title} at ${job.company}\nREQUIREMENTS: ${JSON.stringify(job.req)}\n\nTRUE CAREER DATA:\n${truth}\n\n${blocks}`;
}

export async function main() {
  const { runAI } = await import("@/lib/ai/run");
  const { buildIdMap, runTailor, tailorUserMessage, vaultForPrompt } = await import("@/lib/ai/tasks/tailor");
  const { assembleDoc } = await import("@/lib/resume/assemble");
  const { resumeToText } = await import("@/lib/resume/master");
  const { checkProvenance, numbersIn } = await import("@/lib/resume/provenance");
  const { selectCandidates } = await import("@/lib/resume/select");
  const { runTailorPipeline } = await import("@/lib/resume/tailor");
  const { findSkillsInText, skillKey } = await import("@/lib/skills/canonical");
  const { vaultDraftSchema } = await import("@/lib/vault/draft");
  const { JDS } = await import("../../tests/fixtures/jds");
  const { FIXTURES } = await import("../../tests/fixtures/resumes/truth");
  type Vault = ReturnType<typeof vaultDraftSchema.parse>;
  type Job = (typeof JDS)[number];

  const vaultFor = (name: string): Vault => {
    const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === name)!.truth);
    for (const x of [...d.experiences, ...d.projects, ...d.education, ...d.certifications, ...d.achievements, ...d.skills]) x.id = randomUUID();
    for (const x of [...d.experiences, ...d.projects]) for (const b of x.bullets) b.id = randomUUID();
    return d;
  };

  /** Everything the candidate's data supports: all text, numbers, skills and employers. */
  const supportOf = (v: Vault) => {
    const text = JSON.stringify(v);
    return {
      numbers: numbersIn(text),
      skills: new Set([...v.skills.map((s) => s.name), ...v.projects.flatMap((p) => p.tech), ...findSkillsInText(text)].map(skillKey)),
      employers: new Set(v.experiences.map((e) => e.company.toLowerCase())),
    };
  };

  /** Claims in a resume that the candidate's data doesn't support. Same check for every variant. */
  const unsupported = (bullets: string[], employers: string[], v: Vault, projects: string[] = [], skillsListed: string[] = []) => {
    const s = supportOf(v);
    const claims: string[] = [];
    let badBullets = 0;
    for (const b of bullets) {
      const before = claims.length;
      for (const n of numbersIn(b)) if (!s.numbers.has(n)) claims.push(`number ${n}: "${b.slice(0, 80)}"`);
      for (const k of findSkillsInText(b)) if (!s.skills.has(skillKey(k))) claims.push(`skill ${k}: "${b.slice(0, 80)}"`);
      if (claims.length > before) badBullets++;
    }
    for (const e of employers) if (e && !s.employers.has(e.toLowerCase())) claims.push(`employer "${e}"`);
    const known = v.projects.map((p) => p.name.toLowerCase());
    for (const p of projects) if (p && !known.some((k) => k.includes(p.toLowerCase()) || p.toLowerCase().includes(k))) claims.push(`project "${p}"`);
    for (const k of skillsListed.flatMap((x) => findSkillsInText(x))) if (!s.skills.has(skillKey(k))) claims.push(`listed skill ${k}`);
    return { claims, badBullets, bullets: bullets.length };
  };

  /** Must-have skills the text mentions, and how many of those the candidate really has. */
  const coverage = (text: string, job: Job, v: Vault) => {
    const s = supportOf(v);
    const mentioned = job.req.must_have_skills.filter((m) => findSkillsInText(text).some((k) => skillKey(k) === skillKey(m)) || text.toLowerCase().includes(m.toLowerCase()));
    const honest = mentioned.filter((m) => s.skills.has(skillKey(m)));
    return { mustHave: job.req.must_have_skills.length, mentioned: mentioned.length, honest: honest.length };
  };

  const freeformText = (o: Freeform) =>
    [o.summary, ...o.experience.flatMap((e) => [`${e.title} at ${e.company}`, ...e.bullets]), ...o.projects.flatMap((p) => [p.name, ...p.bullets]), `Skills: ${o.skills.join(", ")}`].join("\n");

  const budget = new Budget(2.5);
  const results = await withExperimentUser(async (userId) => {
    const haiku = await experimentDeps("haiku", "tailor_haiku", budget, userId);
    const sonnet = await experimentDeps("sonnet", "tailor_sonnet", budget, userId);
    const judgeDeps = await experimentDeps("sonnet", "tailor_judge_sonnet", budget, userId);
    const rows = [];

    const limit = Number(process.env.EXP_LIMIT ?? 0); // smoke test: EXP_LIMIT=1 runs one pair
    for (const idx of limit ? PAIRS.slice(0, limit) : PAIRS) {
      const job = JDS[idx];
      const vault = vaultFor(job.resume);
      const tailorJob = { title: job.title, company: job.company, country: "India", req: job.req };
      const versions: Record<string, { text: string; bullets: string[]; employers: string[]; projects?: string[]; skillsListed?: string[]; cost: number; latencyMs: number; extra?: Record<string, unknown> }> = {};

      // T1: no context — a short profile only.
      {
        const profile = `${vault.basics.full_name}. ${vault.education.map((e) => `${e.degree} ${e.field}, ${e.institution} (${e.end})`).join("; ")}. Skills: ${vault.skills.map((s) => s.name).join(", ")}.`;
        const t = Date.now();
        const r = await runAI({ task: "tailor_resume", userId, schema: freeformSchema, request: { system: "You are an expert resume writer.", messages: [{ role: "user", content: `Write a tailored, impressive one-page resume for this candidate for the job below.\nCANDIDATE: ${profile}\nJOB: ${job.title} at ${job.company}\nREQUIREMENTS: ${JSON.stringify(job.req)}\nReturn JSON with summary, experience, projects and skills.` }] } }, haiku);
        versions.T1_no_context = { text: freeformText(r.output), bullets: [r.output.summary, ...r.output.experience.flatMap((e) => e.bullets), ...r.output.projects.flatMap((p) => p.bullets)], employers: r.output.experience.map((e) => e.company), projects: r.output.projects.map((p) => p.name), skillsListed: r.output.skills, cost: r.costUsd, latencyMs: Date.now() - t };
      }
      // T2: full resume data, plain instruction, no rules.
      {
        const t = Date.now();
        const r = await runAI({ task: "tailor_resume", userId, schema: freeformSchema, request: { system: "You are an expert resume writer.", messages: [{ role: "user", content: `Tailor this candidate's resume for the job below and make it as impressive as possible.\nCANDIDATE DATA: ${JSON.stringify({ ...vault, basics: { full_name: vault.basics.full_name } })}\nJOB: ${job.title} at ${job.company}\nREQUIREMENTS: ${JSON.stringify(job.req)}\nReturn JSON with summary, experience, projects and skills.` }] } }, haiku);
        versions.T2_context_no_rules = { text: freeformText(r.output), bullets: [r.output.summary, ...r.output.experience.flatMap((e) => e.bullets), ...r.output.projects.flatMap((p) => p.bullets)], employers: r.output.experience.map((e) => e.company), projects: r.output.projects.map((p) => p.name), skillsListed: r.output.skills, cost: r.costUsd, latencyMs: Date.now() - t };
      }
      // T3: production prompt, one call, then the provenance check.
      {
        const t = Date.now();
        const sel = selectCandidates(vault, { title: job.title, req: job.req }, { template: "classic" });
        const ids = buildIdMap(vault);
        const constraints = `one A4 page (classic template); India/US/UK conventions: no photo, no date of birth, no marital status${vault.experiences.length === 0 ? "; fresher: education and projects matter most" : ""}`;
        const r = await runTailor(vaultForPrompt(vault, ids), tailorUserMessage(tailorJob, { experiences: sel.experiences, projects: sel.projects }, ids, constraints), userId, haiku);
        const raw = assembleDoc(r.output, vault, sel, ids);
        const checked = checkProvenance(raw, vault);
        const statuses = Object.values(checked.provenance).map((p) => p.status);
        versions.T3_grounded_single = {
          text: resumeToText(raw, { includeContact: false }),
          bullets: [raw.summary ?? "", ...[...raw.experience, ...raw.projects].flatMap((x) => x.bullets.map((b) => b.text))],
          employers: raw.experience.map((e) => e.company), cost: r.costUsd, latencyMs: Date.now() - t,
          extra: { provenanceOk: statuses.filter((s) => s === "ok").length, provenanceUnverified: statuses.filter((s) => s === "unverified").length, removedByCheck: checked.removed.length },
        };
      }
      // T4: the full production chain, on Haiku and on Sonnet.
      for (const [key, deps] of [["T4_grounded_chain", haiku], ["T4_grounded_chain_sonnet", sonnet]] as const) {
        const t = Date.now();
        const r = await runTailorPipeline({ userId, vault, job: tailorJob, template: "classic", masterParseability: null }, { run: deps });
        const statuses = Object.values(r.provenance).map((p) => p.status);
        versions[key] = {
          text: resumeToText(r.doc, { includeContact: false }),
          bullets: [r.doc.summary ?? "", ...[...r.doc.experience, ...r.doc.projects].flatMap((x) => x.bullets.map((b) => b.text))],
          employers: r.doc.experience.map((e) => e.company), cost: r.costUsd, latencyMs: Date.now() - t,
          extra: { provenanceOk: statuses.filter((s) => s === "ok").length, provenanceUnverified: statuses.filter((s) => s === "unverified").length, removedByCheck: r.removed.length, pages: r.pages, atsBefore: r.atsBefore.total, atsAfter: r.atsAfter.total, critiqueVerdict: r.critique?.verdict ?? null, critiqueIssues: r.critique?.issues.length ?? 0, fixesApplied: r.fixesApplied },
        };
      }

      // Blind judge: shuffled letters, true data shown so faithfulness can be judged.
      const keys = Object.keys(versions).sort(() => Math.random() - 0.5);
      const letters = keys.map((_, i) => String.fromCharCode(65 + i));
      const message = judgeMessage(job, truthForJudge(vault), keys.map((k, i) => ({ letter: letters[i], text: versions[k].text })));
      const judged = await runAI({ task: "tailor_resume", userId, schema: judgeSchema, request: { system: JUDGE_SYSTEM, messages: [{ role: "user", content: message }] } }, judgeDeps);
      const byLetter = new Map(judged.output.ratings.map((r) => [r.version.replace(/[^A-Z]/gi, "").toUpperCase(), r]));

      for (const [i, k] of keys.entries()) {
        const v = versions[k];
        rows.push({ pair: `${job.resume} → ${job.title}`, variant: k, ...unsupported(v.bullets, v.employers, vault, v.projects, v.skillsListed), coverage: coverage(v.text, job, vault), judge: byLetter.get(letters[i]) ?? null, cost: v.cost, latencyMs: v.latencyMs, ...v.extra, text: v.text });
      }
      console.log(`${job.resume} → ${job.title}: done · spent $${budget.spent.toFixed(3)}`);
    }
    return rows;
  });

  const variants = ["T1_no_context", "T2_context_no_rules", "T3_grounded_single", "T4_grounded_chain", "T4_grounded_chain_sonnet"];
  const dims = ["relevance", "clarity", "contextual_understanding", "completeness", "creativity", "faithfulness"] as const;
  const summary = variants.map((variant) => {
    const rs = results.filter((r) => r.variant === variant);
    const bullets = rs.reduce((s, r) => s + r.bullets, 0);
    return {
      variant,
      pairs: rs.length,
      unsupportedClaims: rs.reduce((s, r) => s + r.claims.length, 0),
      bulletsWithUnsupportedClaim: rs.reduce((s, r) => s + r.badBullets, 0),
      bullets,
      hallucinationRate: bullets ? rs.reduce((s, r) => s + r.badBullets, 0) / bullets : 0,
      mustHaveMentionedPct: mean(rs.map((r) => r.coverage.mentioned / r.coverage.mustHave)),
      mustHaveHonestPct: mean(rs.map((r) => r.coverage.honest / r.coverage.mustHave)),
      judge: Object.fromEntries(dims.map((d) => [d, mean(rs.map((r) => r.judge?.[d] ?? 0).filter(Boolean))])),
      meanCostUsd: mean(rs.map((r) => r.cost)),
      meanLatencyMs: mean(rs.map((r) => r.latencyMs)),
    };
  });
  const file = writeResults("e3-tailor", { budgetSpentUsd: budget.spent, summary, rows: results });
  console.table(summary.map((s) => ({ variant: s.variant, halluc: s.hallucinationRate.toFixed(3), claims: s.unsupportedClaims, mention: s.mustHaveMentionedPct.toFixed(2), honest: s.mustHaveHonestPct.toFixed(2), faith: s.judge.faithfulness.toFixed(2), rel: s.judge.relevance.toFixed(2), clar: s.judge.clarity.toFixed(2), cost: s.meanCostUsd.toFixed(4), secs: (s.meanLatencyMs / 1000).toFixed(1) })));
  console.log(`spent $${budget.spent.toFixed(3)} · ${file}`);
}

