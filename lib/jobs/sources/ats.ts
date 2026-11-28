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
} as const;
export type AtsType = keyof typeof ATS_ENDPOINTS;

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

export function parseAts(ats: AtsType, json: unknown, token: string, company: string): RawPosting[] {
  if (ats === "greenhouse") return parseGreenhouse(json, token, company);
  if (ats === "lever") return parseLever(json, token, company);
  return parseAshby(json, token, company);
}
