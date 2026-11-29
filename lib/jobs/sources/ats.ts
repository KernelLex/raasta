import { z } from "zod";
import { htmlToText } from "../text";
import type { RawPosting } from "../types";

/**
 * Employer ATS boards (BUILD.md §9.1): public, no-auth job-board APIs. We only ever READ postings;
 * application POST endpoints are never called (§20).
 */
export const ATS_ENDPOINTS = {
  greenhouse: (token: string) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`,
  lever: (token: string) => `https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`,
  ashby: (token: string) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}?includeCompensation=true`,
  // Phase 3b (D-024): boards the harvester discovers in posts. Workday is left out: its job API answers bots with a
  // 429 challenge page, and the harvester never works around bot protection (BUILD.md §9A.9).
  workable: (token: string) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(token)}?details=true`,
  // Big employers list thousands of postings worldwide (Bosch: 5,178); only India's first 100 are fetched.
  smartrecruiters: (token: string) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings?limit=100&country=in`,
  recruitee: (token: string) => `https://${encodeURIComponent(token)}.recruitee.com/api/offers/`,
} as const;
export type AtsType = keyof typeof ATS_ENDPOINTS;
export const ATS_TYPES = Object.keys(ATS_ENDPOINTS) as AtsType[];

// ── Greenhouse ──────────────────────────────────────────
const greenhouseSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      updated_at: z.string().nullish(),
      first_published: z.string().nullish(),
      absolute_url: z.string(),
      location: z.object({ name: z.string().nullish() }).nullish(),
      offices: z.array(z.object({ name: z.string().nullish(), location: z.string().nullish() })).nullish(),
      content: z.string().nullish(),
    }),
  ),
});

export function parseGreenhouse(json: unknown, token: string, company: string): RawPosting[] {
  return greenhouseSchema.parse(json).jobs.map((j) => ({
    source: "greenhouse",
    sourceJobId: String(j.id),
    title: j.title,
    company,
    locations: [j.location?.name ?? "", ...(j.offices ?? []).map((o) => o.location || o.name || "")].filter(Boolean),
    description: htmlToText(j.content),
    applyUrl: j.absolute_url,
    atsType: "greenhouse",
    atsToken: token,
    postedAt: j.first_published ?? j.updated_at ?? null,
    applyPriority: 3,
    raw: { id: j.id, absolute_url: j.absolute_url },
  }));
}

// ── Lever ───────────────────────────────────────────────
const leverSchema = z.array(
  z.object({
    id: z.string(),
    text: z.string(),
    hostedUrl: z.string(),
    applyUrl: z.string().nullish(),
    createdAt: z.number().nullish(),
    workplaceType: z.string().nullish(),
    country: z.string().nullish(),
    descriptionPlain: z.string().nullish(),
    additionalPlain: z.string().nullish(),
    lists: z.array(z.object({ text: z.string().nullish(), content: z.string().nullish() })).nullish(),
    categories: z
      .object({ location: z.string().nullish(), allLocations: z.array(z.string()).nullish(), commitment: z.string().nullish() })
      .nullish(),
    salaryRange: z.object({ min: z.number().nullish(), max: z.number().nullish(), currency: z.string().nullish(), interval: z.string().nullish() }).nullish(),
  }),
);

export function parseLever(json: unknown, token: string, company: string): RawPosting[] {
  return leverSchema.parse(json).map((j) => {
    const lists = (j.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToText(l.content)}`).join("\n\n");
    const salary = j.salaryRange && (j.salaryRange.min || j.salaryRange.max)
      ? { min: j.salaryRange.min ?? null, max: j.salaryRange.max ?? null, currency: j.salaryRange.currency ?? null, period: j.salaryRange.interval?.includes("year") ? "year" : (j.salaryRange.interval ?? null), source: "posted" as const }
      : null;
    return {
      source: "lever",
      sourceJobId: j.id,
      title: j.text,
      company,
      locations: [...new Set([j.categories?.location ?? "", ...(j.categories?.allLocations ?? [])].filter(Boolean))],
      workplace: j.workplaceType,
      employmentRaw: j.categories?.commitment,
      description: [j.descriptionPlain ?? "", lists, j.additionalPlain ?? ""].filter(Boolean).join("\n\n").trim(),
      applyUrl: j.hostedUrl,
      atsType: "lever",
      atsToken: token,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
      salary,
      applyPriority: 3,
      raw: { id: j.id, hostedUrl: j.hostedUrl },
    } satisfies RawPosting;
  });
}

// ── Ashby ───────────────────────────────────────────────
const ashbySchema = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      location: z.string().nullish(),
      secondaryLocations: z.array(z.object({ location: z.string().nullish() })).nullish(),
      isRemote: z.boolean().nullish(),
      workplaceType: z.string().nullish(),
      employmentType: z.string().nullish(),
      descriptionPlain: z.string().nullish(),
      descriptionHtml: z.string().nullish(),
      publishedAt: z.string().nullish(),
      jobUrl: z.string(),
      isListed: z.boolean().nullish(),
      compensation: z
        .object({
          summaryComponents: z
            .array(z.object({ compensationType: z.string().nullish(), interval: z.string().nullish(), currencyCode: z.string().nullish(), minValue: z.number().nullish(), maxValue: z.number().nullish() }))
            .nullish(),
        })
        .nullish(),
    }),
  ),
});

export function parseAshby(json: unknown, token: string, company: string): RawPosting[] {
  return ashbySchema
    .parse(json)
    .jobs.filter((j) => j.isListed !== false)
    .map((j) => {
      const salaryPart = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary" && (c.minValue || c.maxValue));
      return {
        source: "ashby",
        sourceJobId: j.id,
        title: j.title,
        company,
        locations: [j.location ?? "", ...(j.secondaryLocations ?? []).map((s) => s.location ?? "")].filter(Boolean),
        isRemote: Boolean(j.isRemote),
        workplace: j.workplaceType,
        employmentRaw: j.employmentType?.replace(/([a-z])([A-Z])/g, "$1 $2"),
        description: j.descriptionPlain?.trim() || htmlToText(j.descriptionHtml),
        applyUrl: j.jobUrl,
        atsType: "ashby",
        atsToken: token,
        postedAt: j.publishedAt ?? null,
        salary: salaryPart
          ? { min: salaryPart.minValue ?? null, max: salaryPart.maxValue ?? null, currency: salaryPart.currencyCode ?? null, period: salaryPart.interval?.toLowerCase().includes("year") ? "year" : (salaryPart.interval ?? null), source: "posted" as const }
          : null,
        applyPriority: 3,
        raw: { id: j.id, jobUrl: j.jobUrl },
      } satisfies RawPosting;
    });
}

// ── Workable (widget API, details=true carries the description) ──
const workableSchema = z.object({
  name: z.string().nullish(),
  jobs: z.array(
    z.object({
      title: z.string(),
      shortcode: z.string(),
      employment_type: z.string().nullish(),
      telecommuting: z.boolean().nullish(),
      url: z.string(),
      published_on: z.string().nullish(),
      created_at: z.string().nullish(),
      country: z.string().nullish(),
      city: z.string().nullish(),
      state: z.string().nullish(),
      locations: z.array(z.object({ country: z.string().nullish(), city: z.string().nullish(), region: z.string().nullish(), hidden: z.boolean().nullish() })).nullish(),
      description: z.string().nullish(),
    }),
  ),
});

export function parseWorkable(json: unknown, token: string, company: string): RawPosting[] {
  const board = workableSchema.parse(json);
  return board.jobs.map((j) => {
    const places = (j.locations ?? []).filter((l) => !l.hidden).map((l) => [l.city, l.region, l.country].filter(Boolean).join(", "));
    return {
      source: "workable",
      sourceJobId: j.shortcode,
      title: j.title,
      company: board.name || company,
      locations: places.length ? places : [[j.city, j.state, j.country].filter(Boolean).join(", ")].filter(Boolean),
      isRemote: Boolean(j.telecommuting),
      employmentRaw: j.employment_type,
      description: htmlToText(j.description),
      applyUrl: j.url,
      atsType: "workable",
      atsToken: token,
      postedAt: j.published_on || j.created_at || null,
      applyPriority: 3,
      raw: { shortcode: j.shortcode, url: j.url },
    } satisfies RawPosting;
  });
}

// ── SmartRecruiters (list has no description; details are fetched for a few, see fetchBoard) ──
const smartRecruitersListSchema = z.object({
  totalFound: z.number().nullish(),
  content: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      releasedDate: z.string().nullish(),
      company: z.object({ name: z.string().nullish() }).nullish(),
      location: z.object({ city: z.string().nullish(), region: z.string().nullish(), country: z.string().nullish(), remote: z.boolean().nullish(), hybrid: z.boolean().nullish(), fullLocation: z.string().nullish() }).nullish(),
      typeOfEmployment: z.object({ label: z.string().nullish() }).nullish(),
      experienceLevel: z.object({ label: z.string().nullish() }).nullish(),
      function: z.object({ label: z.string().nullish() }).nullish(),
    }),
  ),
});
const smartRecruitersDetailSchema = z.object({
  id: z.string(),
  applyUrl: z.string().nullish(),
  postingUrl: z.string().nullish(),
  jobAd: z.object({ sections: z.record(z.string(), z.object({ title: z.string().nullish(), text: z.string().nullish() }).nullish()).nullish() }).nullish(),
});

export function parseSmartRecruiters(json: unknown, token: string, company: string, details: Map<string, unknown> = new Map()): RawPosting[] {
  return smartRecruitersListSchema.parse(json).content.map((j) => {
    const d = details.has(j.id) ? smartRecruitersDetailSchema.safeParse(details.get(j.id)) : null;
    const sections = d?.success ? Object.values(d.data.jobAd?.sections ?? {}) : [];
    const description = sections.map((s) => [s?.title, htmlToText(s?.text)].filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
    const loc = j.location;
    const postingUrl = (d?.success && d.data.postingUrl) || `https://jobs.smartrecruiters.com/${encodeURIComponent(token)}/${j.id}`;
    return {
      source: "smartrecruiters",
      sourceJobId: j.id,
      title: j.name,
      company: j.company?.name || company,
      locations: [loc?.fullLocation || [loc?.city, loc?.region, loc?.country?.toUpperCase()].filter(Boolean).join(", ")].filter(Boolean),
      isRemote: Boolean(loc?.remote),
      workplace: loc?.remote ? "remote" : loc?.hybrid ? "hybrid" : null,
      employmentRaw: j.typeOfEmployment?.label,
      description: description || [j.function?.label, j.experienceLevel?.label].filter(Boolean).join(" · "),
      applyUrl: postingUrl,
      atsType: "smartrecruiters",
      atsToken: token,
      postedAt: j.releasedDate ?? null,
      applyPriority: 3,
      raw: { id: j.id, postingUrl },
    } satisfies RawPosting;
  });
}

// ── Recruitee ───────────────────────────────────────────
const recruiteeSchema = z.object({
  offers: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      company_name: z.string().nullish(),
      careers_url: z.string(),
      location: z.string().nullish(),
      city: z.string().nullish(),
      country: z.string().nullish(),
      remote: z.boolean().nullish(),
      hybrid: z.boolean().nullish(),
      employment_type_code: z.string().nullish(),
      description: z.string().nullish(),
      requirements: z.string().nullish(),
      published_at: z.string().nullish(),
      created_at: z.string().nullish(),
      locations: z.array(z.object({ city: z.string().nullish(), state: z.string().nullish(), country: z.string().nullish() })).nullish(),
      salary: z.object({ min: z.number().nullish(), max: z.number().nullish(), period: z.string().nullish(), currency: z.string().nullish() }).nullish(),
    }),
  ),
});

/** "2026-11-24 10:10:44 UTC" → ISO. */
const recruiteeDate = (s: string | null | undefined) => (s ? new Date(s.replace(" UTC", "Z").replace(" ", "T")).toISOString() : null);

export function parseRecruitee(json: unknown, token: string, company: string): RawPosting[] {
  return recruiteeSchema.parse(json).offers.map((j) => {
    const places = (j.locations ?? []).map((l) => [l.city, l.state, l.country].filter(Boolean).join(", ")).filter(Boolean);
    const s = j.salary;
    return {
      source: "recruitee",
      sourceJobId: String(j.id),
      title: j.title,
      company: j.company_name || company,
      locations: places.length ? places : [j.location ?? ""].filter(Boolean),
      isRemote: Boolean(j.remote),
      workplace: j.remote ? "remote" : j.hybrid ? "hybrid" : null,
      employmentRaw: j.employment_type_code?.replace(/_/g, " "),
      description: [htmlToText(j.description), htmlToText(j.requirements)].filter(Boolean).join("\n\n"),
      applyUrl: j.careers_url,
      atsType: "recruitee",
      atsToken: token,
      postedAt: recruiteeDate(j.published_at ?? j.created_at),
      salary: s && (s.min || s.max) ? { min: s.min ?? null, max: s.max ?? null, currency: s.currency ?? null, period: s.period === "year" ? "year" : (s.period ?? null), source: "posted" } : null,
      applyPriority: 3,
      raw: { id: j.id, careers_url: j.careers_url },
    } satisfies RawPosting;
  });
}

export function parseAts(ats: AtsType, json: unknown, token: string, company: string, details?: Map<string, unknown>): RawPosting[] {
  if (ats === "greenhouse") return parseGreenhouse(json, token, company);
  if (ats === "lever") return parseLever(json, token, company);
  if (ats === "workable") return parseWorkable(json, token, company);
  if (ats === "smartrecruiters") return parseSmartRecruiters(json, token, company, details);
  if (ats === "recruitee") return parseRecruitee(json, token, company);
  return parseAshby(json, token, company);
}

/** SmartRecruiters detail calls per crawl: newest postings first, the rest keep a short description. */
export const SMARTRECRUITERS_DETAILS_PER_CRAWL = 25;

/**
 * Fetches and parses one employer board. Every ATS is a single GET except SmartRecruiters, whose list has
 * no descriptions: the newest few postings get a detail call each.
 */
export async function fetchBoard(ats: AtsType, token: string, company: string, fetchJson: (url: string) => Promise<unknown>): Promise<RawPosting[]> {
  const json = await fetchJson(ATS_ENDPOINTS[ats](token));
  if (ats !== "smartrecruiters") return parseAts(ats, json, token, company);
  const list = smartRecruitersListSchema.parse(json).content;
  const newest = [...list].sort((a, b) => (b.releasedDate ?? "").localeCompare(a.releasedDate ?? "")).slice(0, SMARTRECRUITERS_DETAILS_PER_CRAWL);
  const details = new Map<string, unknown>();
  for (const p of newest) {
    try {
      details.set(p.id, await fetchJson(`https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(token)}/postings/${encodeURIComponent(p.id)}`));
    } catch {
      // A missing detail only shortens that job's description.
    }
  }
  return parseSmartRecruiters(json, token, company, details);
}
