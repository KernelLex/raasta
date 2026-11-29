import { findSkillsInText } from "@/lib/skills/canonical";
import { isRelevantLocation, parseLocation, type RemoteType } from "./location";
import { cleanCompanyName, dedupeKey, employmentFrom, seniorityFromTitle, type EmploymentType } from "./text";

export type SourceName =
  | "greenhouse" | "lever" | "ashby" | "workable" | "smartrecruiters" | "recruitee"
  | "jsearch" | "adzuna"
  // Harvester (Phase 3b): public posts and free job APIs
  | "telegram" | "feed" | "hn" | "himalayas" | "remoteok" | "career_page";
export const ATS_SOURCES = ["greenhouse", "lever", "ashby", "workable", "smartrecruiters", "recruitee"] as const;

/** One job in our shape, ready for ingest_jobs(). Matches the SQL function's fields. */
export type NormalizedJob = {
  source: SourceName;
  source_job_id: string;
  dedupe_key: string;
  title: string;
  company: string;
  company_domain: string | null;
  company_logo: string | null;
  country: string | null;
  city: string | null;
  location_raw: string;
  remote: RemoteType;
  employment_type: EmploymentType | null;
  seniority: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  salary_source: "posted" | "estimated" | null;
  description: string;
  apply_url: string;
  ats_type: string | null;
  ats_board_token: string | null;
  posted_at: string | null;
  skills: string[];
  /** 3 = employer ATS, 2 = aggregator direct-apply link, 1 = other (BUILD.md §9.3 source priority). */
  apply_priority: number;
  raw: Record<string, unknown>;
} & Partial<HarvestedFields>;

/**
 * Fields harvested posts carry (Phase 3b). ingest_jobs keeps existing values and fills these only when empty.
 * `place` is where the job was seen ("telegram:freshersdunia"), so seen_count counts channels, not adapters.
 */
export type HarvestedFields = {
  place: string;
  req: Record<string, unknown> | null;
  eligibility: { batches: number[]; branches: string[]; degrees: string[]; min_cgpa: number | null } | null;
  deadline: string | null;
  years_min: number | null;
  years_max: number | null;
  /** Set only for likely scams: ingest_jobs then keeps the item out of every other job (its own "scam:" row). */
  verification: "likely_scam";
  scam_score: number;
  scam_reasons: string[];
};

export type RawPosting = {
  source: SourceName;
  sourceJobId: string;
  title: string;
  company: string;
  locations: string[];
  isRemote?: boolean;
  workplace?: string | null;
  employmentRaw?: string | null;
  description: string;
  applyUrl: string;
  atsType?: string | null;
  atsToken?: string | null;
  postedAt?: string | null;
  salary?: { min: number | null; max: number | null; currency: string | null; period: string | null; source: "posted" | "estimated" } | null;
  companyDomain?: string | null;
  companyLogo?: string | null;
  applyPriority: number;
  raw: Record<string, unknown>;
  extra?: Partial<HarvestedFields>;
};

const MAX_DESCRIPTION = 20_000;

/**
 * RawPosting → NormalizedJob, picking the first location that's relevant for `countries`
 * (multi-location jobs often list an Indian office second). Returns null if none is relevant.
 */
export function normalizePosting(p: RawPosting, countries: string[]): NormalizedJob | null {
  const title = p.title.replace(/\s+/g, " ").trim();
  if (!title || !p.applyUrl) return null;
  const candidates = p.locations.length ? p.locations : [""];
  let chosen: { raw: string; loc: ReturnType<typeof parseLocation> } | null = null;
  for (const raw of candidates) {
    const loc = parseLocation(raw, { isRemote: p.isRemote, workplace: p.workplace });
    if (isRelevantLocation(loc, raw, countries, title)) {
      chosen = { raw, loc };
      break;
    }
  }
  if (!chosen) return null;

  const company = cleanCompanyName(p.company);
  const description = p.description.slice(0, MAX_DESCRIPTION);
  return {
    source: p.source,
    source_job_id: p.sourceJobId,
    dedupe_key: dedupeKey(company, title, chosen.loc.city ?? chosen.loc.remote),
    title,
    company,
    company_domain: p.companyDomain ?? null,
    company_logo: p.companyLogo ?? null,
    country: chosen.loc.country,
    city: chosen.loc.city,
    location_raw: p.locations.join(" | ").slice(0, 500),
    remote: chosen.loc.remote,
    employment_type: employmentFrom(p.employmentRaw, title),
    seniority: seniorityFromTitle(title),
    salary_min: p.salary?.min ?? null,
    salary_max: p.salary?.max ?? null,
    salary_currency: p.salary?.currency ?? null,
    salary_period: p.salary?.period ?? null,
    salary_source: p.salary ? p.salary.source : null,
    description,
    apply_url: p.applyUrl,
    ats_type: p.atsType ?? null,
    ats_board_token: p.atsToken ?? null,
    posted_at: p.postedAt ?? null,
    skills: findSkillsInText(`${title}\n${description}`),
    apply_priority: p.applyPriority,
    raw: p.raw,
    ...p.extra,
  };
}
