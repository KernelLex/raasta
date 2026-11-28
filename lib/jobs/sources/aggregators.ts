import { z } from "zod";
import { boardFromUrl } from "../discover-boards";
import { htmlToText } from "../text";
import type { RawPosting } from "../types";

/**
 * Aggregator APIs (BUILD.md §9.1). JSearch = Google for Jobs (includes LinkedIn/Indeed/Glassdoor listings,
 * which we never scrape ourselves); Adzuna = job search + salary data. Both need keys (deferred, see PROGRESS).
 */

// ── JSearch ─────────────────────────────────────────────
export const JSEARCH_ENDPOINT = {
  openwebninja: { url: "https://api.openwebninja.com/jsearch/search", headers: (key: string) => ({ "x-api-key": key }) },
  rapidapi: { url: "https://jsearch.p.rapidapi.com/search", headers: (key: string) => ({ "x-rapidapi-key": key, "x-rapidapi-host": "jsearch.p.rapidapi.com" }) },
} as const;

const jsearchSchema = z.object({
  status: z.string().nullish(),
  data: z.array(
    z.object({
      job_id: z.string(),
      employer_name: z.string().nullish(),
      employer_logo: z.string().nullish(),
      employer_website: z.string().nullish(),
      job_publisher: z.string().nullish(),
      job_employment_type: z.string().nullish(),
      job_title: z.string(),
      job_apply_link: z.string().nullish(),
      job_apply_is_direct: z.boolean().nullish(),
      apply_options: z.array(z.object({ publisher: z.string().nullish(), apply_link: z.string(), is_direct: z.boolean().nullish() })).nullish(),
      job_description: z.string().nullish(),
      job_is_remote: z.boolean().nullish(),
      job_posted_at_datetime_utc: z.string().nullish(),
      job_city: z.string().nullish(),
      job_state: z.string().nullish(),
      job_country: z.string().nullish(),
      job_min_salary: z.number().nullish(),
      job_max_salary: z.number().nullish(),
      job_salary_currency: z.string().nullish(),
      job_salary_period: z.string().nullish(),
    }),
  ),
});

export function parseJSearch(json: unknown): RawPosting[] {
  return jsearchSchema.parse(json).data.flatMap((j) => {
    // Prefer an employer ATS link among the apply options; else the direct link; else the first.
    const options = [...(j.apply_options ?? []), ...(j.job_apply_link ? [{ apply_link: j.job_apply_link, is_direct: j.job_apply_is_direct, publisher: j.job_publisher }] : [])];
    const ats = options.map((o) => ({ o, board: boardFromUrl(o.apply_link) })).find((x) => x.board);
    const direct = options.find((o) => o.is_direct);
    const chosen = ats?.o ?? direct ?? options[0];
    if (!chosen || !j.employer_name) return [];
    return [
      {
        source: "jsearch" as const,
        sourceJobId: j.job_id,
        title: j.job_title,
        company: j.employer_name,
        locations: [[j.job_city, j.job_state, j.job_country].filter(Boolean).join(", ")],
        isRemote: Boolean(j.job_is_remote),
        employmentRaw: j.job_employment_type,
        description: j.job_description ?? "",
        applyUrl: chosen.apply_link,
        atsType: ats?.board?.ats ?? null,
        atsToken: ats?.board?.token ?? null,
        postedAt: j.job_posted_at_datetime_utc ?? null,
        salary:
          j.job_min_salary || j.job_max_salary
            ? { min: j.job_min_salary ?? null, max: j.job_max_salary ?? null, currency: j.job_salary_currency ?? null, period: j.job_salary_period?.toLowerCase() ?? null, source: "estimated" as const }
            : null,
        companyDomain: j.employer_website ? safeHost(j.employer_website) : null,
        companyLogo: j.employer_logo ?? null,
        applyPriority: ats ? 3 : chosen.is_direct ? 2 : 1,
        raw: { job_id: j.job_id, publisher: j.job_publisher, apply_links: options.map((o) => o.apply_link) },
      },
    ];
  });
}

// ── Adzuna ──────────────────────────────────────────────
export const ADZUNA_COUNTRIES = new Set(["in", "gb", "us", "sg", "ca", "au", "de", "nl", "fr", "at", "be", "br", "ch", "es", "it", "mx", "nz", "pl", "za"]);

const adzunaSchema = z.object({
  results: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      title: z.string(),
      description: z.string().nullish(),
      created: z.string().nullish(),
      redirect_url: z.string(),
      company: z.object({ display_name: z.string().nullish() }).nullish(),
      location: z.object({ display_name: z.string().nullish(), area: z.array(z.string()).nullish() }).nullish(),
      salary_min: z.number().nullish(),
      salary_max: z.number().nullish(),
      salary_is_predicted: z.union([z.string(), z.number()]).nullish(),
      contract_time: z.string().nullish(),
      contract_type: z.string().nullish(),
    }),
  ),
});

const COUNTRY_CURRENCY: Record<string, string> = { in: "INR", gb: "GBP", us: "USD", sg: "SGD", ca: "CAD", au: "AUD", de: "EUR", nl: "EUR" };

export function parseAdzuna(json: unknown, country: string): RawPosting[] {
  return adzunaSchema.parse(json).results.flatMap((j) => {
    const company = j.company?.display_name;
    if (!company) return [];
    const area = j.location?.area ?? [];
    const predicted = String(j.salary_is_predicted ?? "0") === "1";
    return [
      {
        source: "adzuna" as const,
        sourceJobId: String(j.id),
        title: htmlToText(j.title),
        company,
        locations: [[j.location?.display_name, area[0]].filter(Boolean).join(", ")],
        employmentRaw: [j.contract_time, j.contract_type].filter(Boolean).join(" "),
        description: htmlToText(j.description),
        applyUrl: j.redirect_url,
        postedAt: j.created ?? null,
        salary:
          j.salary_min || j.salary_max
            ? { min: j.salary_min ?? null, max: j.salary_max ?? null, currency: COUNTRY_CURRENCY[country] ?? null, period: "year", source: predicted ? ("estimated" as const) : ("posted" as const) }
            : null,
        applyPriority: 1,
        raw: { id: j.id },
      },
    ];
  });
}

function safeHost(u: string): string | null {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
