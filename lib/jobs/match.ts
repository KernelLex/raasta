import { canonicalSkill, skillKey } from "@/lib/skills/canonical";
import { titleFits } from "./roles";
import { SENIORITY_LADDER, seniorityFromTitle, type Seniority } from "./text";

/**
 * Deterministic, explainable match score (BUILD.md §9.4).
 * Hard filters first, then: 0.40 skills + 0.20 semantic + 0.15 experience + 0.10 location + 0.10 salary + 0.05 recency.
 * Component points are integers that add up EXACTLY to the score (largest-remainder rounding).
 */
export type MatchProfile = {
  /** Every skill the vault shows (lib/vault/skills.ts). */
  skills: string[];
  /** The part of `skills` that appears only in experience text, not on the skills list (tailoring brings it forward). */
  reframeSkills?: string[];
  years: number | null;
  seniority: Seniority | null;
  countries: string[];
  cities: string[];
  remotePref: ("onsite" | "hybrid" | "remote")[];
  openToRelocate: boolean;
  needsVisa: boolean;
  employmentTypes: string[];
  salaryMin: number | null;
  salaryCurrency: string | null;
  targetTitles: string[];
  graduationYear: number | null;
  branch: string | null;
  degree: string | null;
  cgpa: number | null;
};

export type JobReq = {
  must_have_skills?: string[];
  nice_to_have_skills?: string[];
  years_min?: number | null;
  years_max?: number | null;
  seniority?: string | null;
  work_auth_notes?: string;
};

export type MatchJob = {
  id: string;
  title: string;
  country: string | null;
  city: string | null;
  remote: "onsite" | "hybrid" | "remote" | "unknown";
  employment_type: string | null;
  seniority: string | null;
  years_min: number | null;
  years_max: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  skills: string[];
  req: JobReq | null;
  eligibility: { batches?: number[]; branches?: string[]; degrees?: string[]; min_cgpa?: number | null } | null;
  verification: string;
  posted_at: string | null;
  first_seen_at: string | null;
  similarity: number | null;
  added_by?: string | null;
};

export const WEIGHTS = { skills: 0.4, semantic: 0.2, experience: 0.15, location: 0.1, salary: 0.1, recency: 0.05 } as const;
export const LABELS: Record<keyof typeof WEIGHTS, string> = {
  skills: "Skills you have",
  semantic: "Overall fit",
  experience: "Experience level",
  location: "Location",
  salary: "Pay",
  recency: "How recent",
};

export type MatchComponent = { key: keyof typeof WEIGHTS; label: string; weight: number; value: number; points: number };
export type MatchBreakdown = {
  components: MatchComponent[];
  matched_skills: string[];
  missing_must_haves: string[];
  missing_nice: string[];
  /** Matched only through experience text: the tailored resume names them (absent on matches scored before 2026-12-01). */
  reframe_skills?: string[];
};
export type MatchResult = { score: number; breakdown: MatchBreakdown } | { excluded: string };

const key = (s: string) => skillKey(canonicalSkill(s) ?? s);
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const DAY = 24 * 60 * 60 * 1000;

/** Integer points per component that sum exactly to the rounded total. */
export function allocatePoints(raw: number[]): { points: number[]; total: number } {
  const total = Math.round(raw.reduce((s, x) => s + x, 0));
  const floors = raw.map((x) => Math.floor(x));
  let rest = total - floors.reduce((s, x) => s + x, 0);
  const order = raw.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return { points: floors, total };
}

export function scoreMatch(p: MatchProfile, j: MatchJob, now = Date.now(), opts: { skipFilters?: boolean } = {}): MatchResult {
  // ── Hard filters (skipped for jobs the user added themselves) ──
  if (j.verification === "likely_scam") return { excluded: "likely_scam" };
  const inCountry = j.country !== null && p.countries.includes(j.country);
  if (!opts.skipFilters) {
  if (!inCountry && j.remote !== "remote") return { excluded: "location" };
  if (j.remote === "remote" && !p.remotePref.includes("remote") && !inCountry) return { excluded: "remote_pref" };
  if (j.remote === "onsite" && !p.remotePref.includes("onsite") && !p.remotePref.includes("hybrid")) return { excluded: "remote_pref" };
  if (j.employment_type && p.employmentTypes.length && !p.employmentTypes.includes(j.employment_type)) return { excluded: "employment_type" };
  if (p.needsVisa && /no (visa )?sponsorship|not sponsor|cannot sponsor|must be authori[sz]ed/i.test(j.req?.work_auth_notes ?? "")) return { excluded: "visa" };
  if (p.targetTitles.length && !titleFits(j.title, p.targetTitles)) return { excluded: "role" };
  const el = j.eligibility;
  if (el) {
    if (el.batches?.length && p.graduationYear && !el.batches.includes(p.graduationYear)) return { excluded: "batch" };
    if (el.min_cgpa && p.cgpa !== null && p.cgpa < el.min_cgpa) return { excluded: "cgpa" };
    if (el.branches?.length && p.branch && !el.branches.some((b) => p.branch!.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(p.branch!.toLowerCase()))) return { excluded: "branch" };
  }
  }

  const jobSeniority = (j.req?.seniority as Seniority | undefined) ?? (j.seniority as Seniority | null) ?? seniorityFromTitle(j.title);
  const yearsMin = j.req?.years_min ?? j.years_min;
  const yearsMax = j.req?.years_max ?? j.years_max;
  const userYears = p.years ?? (p.seniority === "intern" || p.seniority === "entry" ? 0 : null);
  // Hide roles two or more levels above the person (e.g. mid → lead), and ones needing 3+ more years.
  if (!opts.skipFilters && p.seniority && jobSeniority && SENIORITY_LADDER.indexOf(jobSeniority) - SENIORITY_LADDER.indexOf(p.seniority) >= 2) return { excluded: "too_senior" };
  if (!opts.skipFilters && yearsMin != null && userYears != null && yearsMin > userYears + 3) return { excluded: "too_senior" };

  // ── Skills (must-haves 2x, nice-to-haves 1x) ──
  const have = new Set(p.skills.map(key));
  const reframeKeys = new Set((p.reframeSkills ?? []).map(key));
  const must = [...new Set((j.req?.must_have_skills ?? []).map((s) => canonicalSkill(s) ?? s))];
  const nice = [...new Set((j.req?.nice_to_have_skills ?? (must.length ? [] : j.skills)).map((s) => canonicalSkill(s) ?? s))].filter((s) => !must.includes(s));
  const matched = [...must, ...nice].filter((s) => have.has(key(s)));
  const missingMust = must.filter((s) => !have.has(key(s)));
  const missingNice = nice.filter((s) => !have.has(key(s)));
  const denom = 2 * must.length + nice.length;
  const rawCoverage = denom === 0 ? 0.5 : (2 * (must.length - missingMust.length) + (nice.length - missingNice.length)) / denom;
  // A job with only 1–3 detectable skills says little: pull its coverage toward neutral until requirements are extracted.
  const listed = must.length + nice.length;
  const skills = j.req?.must_have_skills?.length ? rawCoverage : 0.5 + (rawCoverage - 0.5) * Math.min(1, listed / 4);

  // ── Semantic (gte-small similarities sit around 0.75 unrelated → 0.95 near-identical) ──
  const semantic = j.similarity == null ? 0.5 : clamp01((j.similarity - 0.75) / 0.2);

  // ── Experience ──
  let experience = 0.5;
  if (yearsMin != null && userYears != null) {
    if (userYears >= yearsMin) experience = yearsMax != null && userYears > yearsMax + 3 ? 0.7 : 1;
    else experience = clamp01(1 - (yearsMin - userYears) / 3);
  } else if (jobSeniority && p.seniority) {
    const d = Math.abs(SENIORITY_LADDER.indexOf(jobSeniority) - SENIORITY_LADDER.indexOf(p.seniority));
    experience = [1, 0.6, 0.2, 0, 0][d] ?? 0;
  }

  // ── Location ──
  let location = 0.5;
  const cityHit = j.city && p.cities.some((c) => c.toLowerCase() === j.city!.toLowerCase());
  if (j.remote === "remote" && p.remotePref.includes("remote")) location = 1;
  else if (cityHit) location = 1;
  else if (inCountry) location = p.cities.length === 0 ? 0.8 : p.openToRelocate ? 0.7 : 0.4;

  // ── Salary (only when both sides are known, same currency) ──
  let salary = 0.5;
  const jobPay = j.salary_max ?? j.salary_min;
  if (p.salaryMin && jobPay && j.salary_currency && j.salary_currency === p.salaryCurrency) salary = clamp01(jobPay / p.salaryMin);

  // ── Recency ──
  const posted = new Date(j.posted_at ?? j.first_seen_at ?? now).getTime();
  const days = Math.max(0, (now - posted) / DAY);
  const recency = days <= 3 ? 1 : clamp01(1 - (days - 3) / 42);

  const values = { skills, semantic, experience, location, salary, recency };
  const keys = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[];
  const { points, total } = allocatePoints(keys.map((k) => 100 * WEIGHTS[k] * values[k]));
  return {
    score: total,
    breakdown: {
      components: keys.map((k, i) => ({ key: k, label: LABELS[k], weight: WEIGHTS[k], value: Math.round(values[k] * 100) / 100, points: points[i] })),
      matched_skills: matched,
      missing_must_haves: missingMust,
      missing_nice: missingNice.slice(0, 10),
      reframe_skills: matched.filter((s) => reframeKeys.has(key(s))),
    },
  };
}
