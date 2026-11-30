import { roleFamilies } from "@/lib/jobs/roles";
import { canonicalSkill, findSkillsInText, skillKey } from "@/lib/skills/canonical";
import type { ResumeDoc } from "@/lib/resume/schema";
import { scoreResume, type ParseabilityFlags } from "./resume-score";
import { emptyDraft } from "@/lib/vault/draft";

/**
 * JD-specific ATS score, 0–100 (BUILD.md §11.2). Deterministic: recomputed instantly on every edit.
 * must-haves 35 · nice-to-haves 10 · title 10 · experience 10 · keyword placement 10 · focus 10 · parseability 15.
 * Focus (D-031) is what tailoring changes: coverage only asks whether a skill appears anywhere, so the full master
 * resume (every skill, every bullet) always matched a tailored one and "before → after" never moved.
 */
export type JobForScore = {
  title: string;
  req: { must_have_skills?: string[]; nice_to_have_skills?: string[]; years_min?: number | null; years_max?: number | null } | null;
  skills?: string[];
};

export type AtsPart = { key: string; label: string; max: number; earned: number };
export type KeywordCoverage = { covered: string[]; you_have: string[]; gaps: string[] };
export type AtsResult = { total: number; parts: AtsPart[]; coverage: KeywordCoverage };

const canon = (s: string) => canonicalSkill(s) ?? s.trim();
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ").filter((w) => w.length > 1 && !["and", "the", "of", "for", "with", "in", "at"].includes(w)));

function docSkillKeys(doc: ResumeDoc) {
  const listed = [...doc.skills.flatMap((g) => g.items), ...doc.projects.flatMap((p) => p.tech)].map((s) => skillKey(canon(s)));
  const bulletText = [...doc.experience, ...doc.projects].flatMap((x) => x.bullets.map((b) => b.text)).join("\n");
  const inBullets = new Set(findSkillsInText(bulletText).map(skillKey));
  const inProse = findSkillsInText(`${doc.summary ?? ""}\n${doc.basics.headline ?? ""}`).map(skillKey);
  return { all: new Set([...listed, ...inBullets, ...inProse]), inBullets };
}

function yearsInDoc(doc: ResumeDoc): number {
  let months = 0;
  const now = new Date();
  for (const e of doc.experience) {
    if (!e.start) continue;
    const s = new Date(`${e.start.length === 4 ? `${e.start}-01` : e.start}-01`);
    const end = !e.end || e.end === "Present" ? now : new Date(`${e.end.length === 4 ? `${e.end}-12` : e.end}-01`);
    months += Math.max(0, (end.getFullYear() - s.getFullYear()) * 12 + end.getMonth() - s.getMonth());
  }
  return months / 12;
}

export function atsScore(doc: ResumeDoc, job: JobForScore, opts: { parseability?: ParseabilityFlags | null; vaultSkills?: string[] } = {}): AtsResult {
  const must = [...new Set((job.req?.must_have_skills ?? []).map(canon))];
  const nice = [...new Set((job.req?.nice_to_have_skills ?? (must.length ? [] : (job.skills ?? []))).map(canon))].filter((s) => !must.includes(s));
  const { all, inBullets } = docSkillKeys(doc);
  const has = (s: string) => all.has(skillKey(s));
  const r1 = (n: number) => Math.round(n * 10) / 10;

  const mustHit = must.filter(has);
  const niceHit = nice.filter(has);
  const mustPts = must.length ? (35 * mustHit.length) / must.length : 17.5;
  const nicePts = nice.length ? (10 * niceHit.length) / nice.length : 5;

  // Title: same role family, plus word overlap with the headline or latest title.
  const docTitles = [doc.basics.headline ?? "", doc.experience[0]?.title ?? ""].filter(Boolean);
  const jobTokens = tokens(job.title);
  let titlePts = 0;
  for (const t of docTitles) {
    const tt = tokens(t);
    const overlap = [...jobTokens].filter((w) => tt.has(w)).length / Math.max(1, jobTokens.size);
    const family = [...roleFamilies(t)].some((f) => roleFamilies(job.title).has(f)) ? 5 : 0;
    titlePts = Math.max(titlePts, Math.min(10, family + 5 * overlap));
  }
  if (docTitles.length === 0) titlePts = 3;

  const years = yearsInDoc(doc);
  const min = job.req?.years_min ?? null;
  const max = job.req?.years_max ?? null;
  let expPts = 6;
  if (min !== null) expPts = years >= min ? (max !== null && years > max + 3 ? 7 : 10) : Math.max(0, 10 * (1 - (min - years) / 3));

  const covered = [...mustHit, ...niceHit];
  const placementPts = covered.length ? (10 * covered.filter((s) => inBullets.has(skillKey(s))).length) / covered.length : 5;

  // Focus: the share of points that show something this job asks for (a project's tech counts for its points).
  // A focused one-page resume gets full marks from 60% up; a resume full of unrelated points scores low.
  const wantedKeys = new Set([...must, ...nice].map(skillKey));
  const points = [
    ...doc.experience.flatMap((e) => e.bullets.map((b) => findSkillsInText(b.text))),
    ...doc.projects.flatMap((p) => p.bullets.map((b) => [...findSkillsInText(b.text), ...p.tech.map(canon)])),
  ];
  const relevant = points.filter((skills) => skills.some((s) => wantedKeys.has(skillKey(s)))).length;
  const focusPts = wantedKeys.size && points.length ? 10 * Math.min(1, relevant / points.length / 0.6) : 5;

  let parsePts = 15;
  if (opts.parseability) {
    const p = scoreResume({ draft: emptyDraft(), parseability: opts.parseability, demandSkills: null, rubric: null }).parts.find((x) => x.key === "parseability");
    parsePts = p ? (15 * p.earned) / p.max : 15;
  }

  const parts: AtsPart[] = [
    { key: "must", label: "Must-have skills", max: 35, earned: r1(mustPts) },
    { key: "nice", label: "Nice-to-have skills", max: 10, earned: r1(nicePts) },
    { key: "title", label: "Title match", max: 10, earned: r1(titlePts) },
    { key: "experience", label: "Experience level", max: 10, earned: r1(expPts) },
    { key: "placement", label: "Keywords in your points", max: 10, earned: r1(placementPts) },
    { key: "focus", label: "Focused on this job", max: 10, earned: r1(focusPts) },
    { key: "parseability", label: "Readable by hiring systems", max: 15, earned: r1(parsePts) },
  ];

  const vault = new Set((opts.vaultSkills ?? []).map((s) => skillKey(canon(s))));
  const wanted = [...must, ...nice];
  const coverage: KeywordCoverage = {
    covered: wanted.filter(has),
    you_have: wanted.filter((s) => !has(s) && vault.has(skillKey(s))),
    gaps: wanted.filter((s) => !has(s) && !vault.has(skillKey(s))),
  };
  return { total: Math.round(parts.reduce((s, p) => s + p.earned, 0)), parts, coverage };
}
