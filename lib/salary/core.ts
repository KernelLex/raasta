import { z } from "zod";
import { COUNTRY_RULES } from "@/lib/preferences/schema";

/**
 * Salary reality check (BUILD.md §14/E2). Pure maths: every data point carries its source, the summary is
 * computed from those points only, and nothing is shown without a source behind it.
 */
export type SourceKind = "posted" | "adzuna" | "jsearch" | "web";
export const sourceSchema = z.object({ kind: z.enum(["posted", "adzuna", "jsearch", "web"]), label: z.string(), url: z.string().optional(), jobId: z.string().optional() });
export type SalarySource = z.infer<typeof sourceSchema>;

/** One yearly range from one source (low may equal high for a single figure). `weight` = how many salaries it stands for. */
export type SalaryPoint = { low: number; high: number; currency: string; weight: number; source: SalarySource };

/** Yearly amount from a posted period ("1 HOUR", "per-month-salary", "year", …). Unknown periods → null. */
export function toYearly(amount: number, period: string | null | undefined): number | null {
  const p = (period ?? "year").toLowerCase();
  if (/year|annual|annum|^$/.test(p)) return amount;
  if (/month/.test(p)) return amount * 12;
  if (/week/.test(p)) return amount * 52;
  if (/day|daily/.test(p)) return amount * 260;
  if (/hour/.test(p)) return amount * 2080;
  return null;
}

export const currencyFor = (country: string) => COUNTRY_RULES[country]?.currency ?? "USD";

/** "₹8.5 LPA" for India; "$85,000" / "£42,000" elsewhere (local currency). */
export function formatPay(amount: number, currency: string): string {
  if (currency === "INR") {
    const lakhs = Math.round((amount / 100_000) * 10) / 10;
    return `₹${String(lakhs).replace(/\.0$/, "")} LPA`;
  }
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(Math.round(amount / 1000) * 1000);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString("en-US")}`;
  }
}

export function formatRange(low: number, high: number, currency: string): string {
  if (currency === "INR") {
    const a = formatPay(low, currency).replace(" LPA", "");
    const b = formatPay(high, currency).replace("₹", "");
    return a === `₹${b.replace(" LPA", "")}` ? formatPay(low, currency) : `${a}–${b}`;
  }
  return `${formatPay(low, currency)}–${formatPay(high, currency)}`;
}

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

export type SalaryStats = { p25: number; median: number; p75: number; n: number; currency: string; byKind: Partial<Record<SourceKind, number>> };

/** Percentiles over range midpoints, weighted by how many salaries each point stands for. Other currencies are left out. */
export function summarize(points: SalaryPoint[], currency: string): SalaryStats | null {
  const usable = points.filter((p) => p.currency === currency && p.low > 0 && p.high >= p.low);
  const mids: number[] = [];
  const byKind: Partial<Record<SourceKind, number>> = {};
  for (const p of usable) {
    const w = Math.max(1, Math.min(50, Math.round(p.weight)));
    for (let i = 0; i < w; i++) mids.push((p.low + p.high) / 2);
    byKind[p.source.kind] = (byKind[p.source.kind] ?? 0) + w;
  }
  if (!mids.length) return null;
  mids.sort((a, b) => a - b);
  return { p25: quantile(mids, 0.25), median: quantile(mids, 0.5), p75: quantile(mids, 0.75), n: mids.length, currency, byKind };
}

export type Confidence = "high" | "medium" | "low";

/** High: 15+ salaries, mostly from real postings or salary data. Web-only data is never "high". */
export function confidenceOf(s: SalaryStats): Confidence {
  const data = (s.byKind.posted ?? 0) + (s.byKind.adzuna ?? 0) + (s.byKind.jsearch ?? 0);
  if (s.n >= 15 && data / s.n >= 0.5) return "high";
  if (s.n >= 6 || (data >= 3 && s.n >= 4)) return "medium";
  return "low";
}

export type AskPosition = "below" | "within" | "above";
export function askPosition(ask: number, s: SalaryStats): AskPosition {
  if (ask < s.p25) return "below";
  if (ask > s.p75) return "above";
  return "within";
}

/** The user's expected pay: LPA for India (e.g. 8.5), a yearly amount elsewhere. */
export function askToYearly(input: number, currency: string): number {
  return currency === "INR" ? input * 100_000 : input;
}

export const salaryKey = (role: string, country: string, city: string, seniority: string) =>
  [role, country, city, seniority].map((x) => x.trim().toLowerCase().replace(/\s+/g, " ")).join("|");

/** What the salary_cache row holds (shared by all users; no personal data). */
export const salaryResultSchema = z.object({
  version: z.literal(1),
  role: z.string(),
  country: z.string(),
  city: z.string(),
  seniority: z.string(),
  currency: z.string(),
  stats: z.object({ p25: z.number(), median: z.number(), p75: z.number(), n: z.number(), currency: z.string(), byKind: z.record(z.string(), z.number()) }).nullable(),
  confidence: z.enum(["high", "medium", "low"]).nullable(),
  sources: z.array(sourceSchema.extend({ count: z.number(), range: z.string() })),
  explanation: z.string(),
});
export type SalaryResult = z.infer<typeof salaryResultSchema>;

/** Every number in the explanation must be one we computed (so nothing unsourced slips in). */
export function explanationNumbersOk(text: string, allowed: string[]): boolean {
  const nums = text.match(/\d[\d,.]*/g) ?? [];
  const ok = new Set(allowed.flatMap((a) => a.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[.,]$/, "")));
  return nums.every((n) => ok.has(n.replace(/[.,]$/, "")));
}

export function fallbackExplanation(r: Pick<SalaryResult, "role" | "stats" | "confidence" | "city" | "country">): string {
  if (!r.stats) return `We couldn't find enough salary data for ${r.role} yet.`;
  const where = r.city || r.country;
  return `For ${r.role} roles in ${where}, the middle half of the salaries we found sit between ${formatPay(r.stats.p25, r.stats.currency)} and ${formatPay(r.stats.p75, r.stats.currency)}, with a median of ${formatPay(r.stats.median, r.stats.currency)}. This is based on ${r.stats.n} salaries, so treat it as a ${r.confidence} confidence guide.`;
}
