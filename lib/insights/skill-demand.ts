import { roleFamilies } from "@/lib/jobs/roles";

/**
 * Skill demand (BUILD.md §13): for each role family + country (+ big cities), the share of jobs posted in the
 * last 30 days that ask for each skill, and the change vs the 30 days before. Pure and deterministic; the
 * nightly job feeds it rows from `jobs` and stores the result in `skill_demand`.
 *
 * Window: a job counts on the day it was posted (posted_at, or first_seen_at when the source has no date).
 * Only crawled jobs (not users' private ones) and never likely scams.
 */
export type DemandJob = { title: string; skills: string[] | null; country: string | null; city: string | null; at: string };

export type DemandRow = {
  skill: string;
  family: string;
  country: string;
  city: string;
  window_days: number;
  job_count: number;
  total: number;
  share: number;
  prev_share: number | null;
  trend: number | null;
};

export const DEMAND = { windowDays: 30, minTotal: 10, minCount: 2, minCityTotal: 30 } as const;

type Bucket = { total: number; prevTotal: number; counts: Map<string, number>; prevCounts: Map<string, number> };

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export function computeSkillDemand(jobs: DemandJob[], now: number, opts: Partial<typeof DEMAND> = {}): DemandRow[] {
  const o = { ...DEMAND, ...opts };
  const day = 86_400_000;
  const start = now - o.windowDays * day;
  const prevStart = now - 2 * o.windowDays * day;
  const buckets = new Map<string, Bucket>();
  const bucket = (k: string) => {
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = { total: 0, prevTotal: 0, counts: new Map(), prevCounts: new Map() }));
    return b;
  };

  for (const j of jobs) {
    const t = Date.parse(j.at);
    if (!j.country || Number.isNaN(t) || t > now || t < prevStart) continue;
    const current = t >= start;
    const skills = [...new Set(j.skills ?? [])];
    const families = ["all", ...roleFamilies(j.title)];
    const places = [`${j.country}|`, ...(j.city ? [`${j.country}|${j.city}`] : [])];
    for (const f of families) {
      for (const p of places) {
        const b = bucket(`${f}|${p}`);
        if (current) b.total++;
        else b.prevTotal++;
        const m = current ? b.counts : b.prevCounts;
        for (const s of skills) m.set(s, (m.get(s) ?? 0) + 1);
      }
    }
  }

  const rows: DemandRow[] = [];
  for (const [key, b] of buckets) {
    const [family, country, city] = key.split("|");
    if (b.total < (city ? o.minCityTotal : o.minTotal)) continue;
    for (const [skill, count] of b.counts) {
      if (count < o.minCount) continue;
      const share = round4(count / b.total);
      const prev_share = b.prevTotal >= o.minTotal ? round4((b.prevCounts.get(skill) ?? 0) / b.prevTotal) : null;
      rows.push({
        skill,
        family,
        country,
        city,
        window_days: o.windowDays,
        job_count: count,
        total: b.total,
        share,
        prev_share,
        trend: prev_share === null ? null : round4(share - prev_share),
      });
    }
  }
  return rows.sort((a, b) => a.family.localeCompare(b.family) || a.country.localeCompare(b.country) || a.city.localeCompare(b.city) || b.share - a.share);
}

/** The family a target title belongs to (first match), or "all" when it doesn't map to one. */
export function familyForTitle(title: string): string {
  return [...roleFamilies(title)][0] ?? "all";
}

export const FAMILY_LABEL: Record<string, string> = {
  all: "all roles",
  software: "software engineering",
  data: "data and analytics",
  design: "design",
  product: "product",
  operations: "operations",
  sales: "sales",
  marketing: "marketing",
  hr: "HR and recruiting",
  finance: "finance",
  legal: "legal",
  support: "customer support",
};

/** The learning roadmap covers the top 5 in-demand skills you don't have yet. */
export function roadmapGaps(view: { skills: { skill: string; share: number; count: number; have: boolean }[] } | undefined) {
  return (view?.skills ?? [])
    .filter((s) => !s.have)
    .slice(0, 5)
    .map((s) => ({ skill: s.skill, share: s.share, jobs: s.count }));
}
