import { titleFits } from "@/lib/jobs/roles";

/**
 * Deterministic parts of Career Fit v2 (BUILD.md §13): how many of your matches fit each suggested role, and
 * typical pay from salaries actually posted on those jobs. Never a number without data behind it.
 */
export type MatchedJob = { id: string; title: string; company: string; score: number; salary_min: number | null; salary_max: number | null; salary_currency: string | null; salary_period: string | null };

export const MATCH_THRESHOLD = 50;

export function jobsForRole(role: string, matches: MatchedJob[]) {
  return matches.filter((m) => m.score >= MATCH_THRESHOLD && titleFits(m.title, [role]));
}

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/** "₹6–9.5 LPA" from at least 3 posted yearly INR ranges (midpoints, 25th–75th percentile). */
export function postedPay(jobs: MatchedJob[], min = 3): { text: string; source_label: string } | null {
  const mids = jobs
    .filter((j) => j.salary_currency === "INR" && (j.salary_period === null || j.salary_period === "year") && (j.salary_min || j.salary_max))
    .map((j) => ((j.salary_min ?? j.salary_max)! + (j.salary_max ?? j.salary_min)!) / 2)
    .sort((a, b) => a - b);
  if (mids.length < min) return null;
  const lpa = (n: number) => String(Math.round((n / 100_000) * 2) / 2).replace(/\.0$/, "");
  const lo = lpa(quantile(mids, 0.25));
  const hi = lpa(quantile(mids, 0.75));
  return { text: lo === hi ? `₹${lo} LPA` : `₹${lo}–${hi} LPA`, source_label: `from ${mids.length} salaries posted on these jobs` };
}
