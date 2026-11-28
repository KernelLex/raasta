import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunDeps } from "@/lib/ai/run";
import { runSalaryExplain } from "@/lib/ai/tasks/salary-explain";
import { runSalaryWebData } from "@/lib/ai/tasks/salary-web-data";
import { env } from "@/lib/env";
import { politeFetchJson, type FetchJson } from "@/lib/jobs/pipeline";
import { titleFits } from "@/lib/jobs/roles";
import { JSEARCH_ENDPOINT } from "@/lib/jobs/sources/aggregators";
import { COUNTRY_RULES } from "@/lib/preferences/schema";
import type { Database, Json } from "@/lib/supabase/database.types";
import { confidenceOf, currencyFor, formatRange, salaryKey, salaryResultSchema, summarize, toYearly, type SalaryPoint, type SalaryResult } from "./core";

/**
 * Gathers salary data in BUILD.md §14/E2 order: (1) salaries posted on our jobs, (2) Adzuna, (3) JSearch,
 * (4) web search only if still thin. Cached 7 days per (role, country, city, level), shared by all users.
 */
type Db = SupabaseClient<Database>;
export const SALARY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const THIN = 6;
const LEVELS = ["intern", "entry", "mid", "senior", "lead"];

const levelFits = (jobLevel: string | null, wanted: string) => {
  if (!wanted || !jobLevel || !LEVELS.includes(jobLevel)) return true;
  return Math.abs(LEVELS.indexOf(jobLevel) - LEVELS.indexOf(wanted)) <= 1;
};

/** (1) Salary ranges posted on crawled jobs for this role/place/level (the city when it has 5+, else the country). */
export async function postedPoints(db: Db, q: { role: string; country: string; city: string; seniority: string }): Promise<SalaryPoint[]> {
  const currency = currencyFor(q.country);
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
  const { data } = await db
    .from("jobs")
    .select("id, title, company, city, seniority, salary_min, salary_max, salary_currency, salary_period")
    .is("added_by", null)
    .neq("verification", "likely_scam")
    .eq("country", q.country)
    .eq("salary_currency", currency)
    .not("salary_min", "is", null)
    .gte("last_seen_at", since)
    .limit(1000);
  const fits = (data ?? []).filter((j) => titleFits(j.title, [q.role]) && levelFits(j.seniority, q.seniority));
  const inCity = q.city ? fits.filter((j) => j.city?.toLowerCase() === q.city.toLowerCase()) : [];
  const chosen = inCity.length >= 5 ? inCity : fits;
  return chosen.flatMap((j) => {
    const lo = toYearly(Number(j.salary_min ?? j.salary_max), j.salary_period);
    const hi = toYearly(Number(j.salary_max ?? j.salary_min), j.salary_period);
    if (!lo || !hi || hi < lo) return [];
    return [{ low: lo, high: hi, currency, weight: 1, source: { kind: "posted" as const, label: `${j.title} · ${j.company}`, jobId: j.id } }];
  });
}

/** (2) Adzuna salary histogram (needs ADZUNA_APP_ID/KEY; skipped otherwise). */
export async function adzunaPoints(q: { role: string; country: string; city: string }, fetchJson: FetchJson = politeFetchJson): Promise<SalaryPoint[]> {
  const e = env();
  if (!e.ADZUNA_APP_ID || !e.ADZUNA_APP_KEY) return [];
  const cc = q.country.toLowerCase();
  const params = new URLSearchParams({ app_id: e.ADZUNA_APP_ID, app_key: e.ADZUNA_APP_KEY, what: q.role, ...(q.city ? { where: q.city } : {}) });
  const json = (await fetchJson(`https://api.adzuna.com/v1/api/jobs/${cc}/histogram?${params}`).catch(() => null)) as { histogram?: Record<string, number> } | null;
  return parseAdzunaHistogram(json, currencyFor(q.country), `https://www.adzuna.${cc === "gb" ? "co.uk" : cc === "in" ? "in" : "com"}/search?q=${encodeURIComponent(q.role)}`);
}

export function parseAdzunaHistogram(json: { histogram?: Record<string, number> } | null, currency: string, url: string): SalaryPoint[] {
  const buckets = Object.entries(json?.histogram ?? {})
    .map(([k, n]) => [Number(k), Number(n)] as const)
    .filter(([k, n]) => k > 0 && n > 0)
    .sort((a, b) => a[0] - b[0]);
  const step = buckets.length > 1 ? buckets[1][0] - buckets[0][0] : 0;
  return buckets.map(([low, n], i) => ({ low, high: buckets[i + 1]?.[0] ?? low + step, currency, weight: n, source: { kind: "adzuna" as const, label: "Adzuna salary data (advertised salaries)", url } }));
}

/** (3) JSearch estimated salary (needs JSEARCH_API_KEY; skipped otherwise). */
export async function jsearchPoints(q: { role: string; country: string; city: string }, fetchJson: FetchJson = politeFetchJson): Promise<SalaryPoint[]> {
  const e = env();
  if (!e.JSEARCH_API_KEY) return [];
  const ep = JSEARCH_ENDPOINT[e.JSEARCH_PROVIDER];
  const place = q.city ? `${q.city}, ${COUNTRY_RULES[q.country]?.name ?? q.country}` : (COUNTRY_RULES[q.country]?.name ?? q.country);
  const url = `${ep.url.replace(/\/search$/, "/estimated-salary")}?${new URLSearchParams({ job_title: q.role, location: place, location_type: q.city ? "CITY" : "COUNTRY", years_of_experience: "ALL" })}`;
  const json = await fetchJson(url, ep.headers(e.JSEARCH_API_KEY)).catch(() => null);
  return parseJSearchSalary(json, currencyFor(q.country));
}

export function parseJSearchSalary(json: unknown, currency: string): SalaryPoint[] {
  const rows = ((json as { data?: unknown[] } | null)?.data ?? []) as { min_salary?: number; max_salary?: number; salary_period?: string; salary_currency?: string; publisher_name?: string }[];
  return rows.flatMap((r) => {
    if (!r.min_salary || !r.max_salary || (r.salary_currency ?? currency).toUpperCase() !== currency) return [];
    const low = toYearly(r.min_salary, r.salary_period);
    const high = toYearly(r.max_salary, r.salary_period);
    if (!low || !high) return [];
    // Each publisher estimate stands for many salaries; count it as 3 so one source can't dominate.
    return [{ low, high, currency, weight: 3, source: { kind: "jsearch" as const, label: `${r.publisher_name ?? "Salary estimate"} (via JSearch)` } }];
  });
}

/** Groups points by source for display: count + the range each source gave. */
function sourceList(points: SalaryPoint[], currency: string): SalaryResult["sources"] {
  const map = new Map<string, { s: SalaryPoint["source"]; count: number; low: number; high: number }>();
  for (const p of points) {
    const key = p.source.jobId ?? p.source.url ?? p.source.label;
    const m = map.get(key);
    if (m) {
      m.count += p.weight;
      m.low = Math.min(m.low, p.low);
      m.high = Math.max(m.high, p.high);
    } else map.set(key, { s: p.source, count: p.weight, low: p.low, high: p.high });
  }
  return [...map.values()].map((m) => ({ ...m.s, count: m.count, range: formatRange(m.low, m.high, currency) })).slice(0, 40);
}

export type SalaryQuery = { role: string; country: string; city: string; seniority: string };

/** Cached result, or gather + explain + cache. */
export async function salaryCheck(admin: Db, q: SalaryQuery, userId: string | null, run: RunDeps, opts: { fetchJson?: FetchJson; now?: number } = {}): Promise<{ result: SalaryResult; cached: boolean }> {
  const key = salaryKey(q.role, q.country, q.city, q.seniority);
  const now = opts.now ?? Date.now();
  const { data: hit } = await admin.from("salary_cache").select("data, fetched_at").eq("key", key).maybeSingle();
  if (hit?.fetched_at && now - Date.parse(hit.fetched_at) < SALARY_TTL_MS) {
    const parsed = salaryResultSchema.safeParse(hit.data);
    if (parsed.success) return { result: parsed.data, cached: true };
  }

  const currency = currencyFor(q.country);
  const points = [...(await postedPoints(admin, q)), ...(await adzunaPoints(q, opts.fetchJson)), ...(await jsearchPoints(q, opts.fetchJson))];
  if ((summarize(points, currency)?.n ?? 0) < THIN) {
    const place = q.city ? `${q.city}, ${COUNTRY_RULES[q.country]?.name ?? q.country}` : (COUNTRY_RULES[q.country]?.name ?? q.country);
    const web = await runSalaryWebData({ role: q.role, place, country: q.country, seniority: q.seniority, currency }, userId, run);
    points.push(...web.points);
  }
  const stats = summarize(points, currency);
  const base = { version: 1 as const, ...q, currency, stats, confidence: stats ? confidenceOf(stats) : null, sources: sourceList(points, currency) };
  const { text } = await runSalaryExplain(base, userId, run);
  const result: SalaryResult = { ...base, explanation: text };
  await admin.from("salary_cache").upsert({ key, data: result as unknown as Json, sources: result.sources as unknown as Json, fetched_at: new Date(now).toISOString() });
  return { result, cached: false };
}
