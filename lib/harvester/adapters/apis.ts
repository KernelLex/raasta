import { z } from "zod";
import { htmlToText } from "@/lib/jobs/text";
import type { RawPosting } from "@/lib/jobs/types";
import type { HttpGet } from "../http";
import { hrefs } from "../links";
import { readableText } from "../text";
import type { CapturedPost, HarvestSource, PollResult } from "../types";

/**
 * Free job APIs (BUILD.md §9A.2 aggregator_api), checked against each one's terms on 2026-11-28 (D-024):
 * - Himalayas: allowed with a visible credit and link back; Apply must use `applicationLink` unchanged; remove
 *   jobs once they expire (their expiry becomes the job's deadline). Responses are cached ~1–2 h upstream.
 * - Remote OK: allowed with a link back to the Remote OK job and the name "Remote OK" (no logo).
 * - HN "Who is hiring?": public comments, read through the Algolia HN API; free text, so they go through the
 *   normal post pipeline (prefilter → Groq).
 * - Remotive is NOT used: its terms forbid showing its jobs behind a sign-up, which Raasta's feed is.
 * Structured jobs come back as `postings` (no AI needed); HN comments as `posts`.
 */

const getJson = async (http: HttpGet, url: string): Promise<unknown> => {
  const res = await http(url, { accept: "application/json" });
  if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return JSON.parse(res.text);
};

// ── Himalayas ───────────────────────────────────────────
const himalayasSchema = z.object({
  jobs: z.array(
    z.object({
      title: z.string(),
      companyName: z.string(),
      employmentType: z.string().nullish(),
      minSalary: z.number().nullish(),
      maxSalary: z.number().nullish(),
      salaryPeriod: z.string().nullish(),
      currency: z.string().nullish(),
      locationRestrictions: z.array(z.string()).nullish(),
      description: z.string().nullish(),
      excerpt: z.string().nullish(),
      pubDate: z.number().nullish(),
      expiryDate: z.number().nullish(),
      applicationLink: z.string(),
      guid: z.string(),
    }),
  ),
});
const PERIOD: Record<string, string> = { annual: "year", yearly: "year", monthly: "month", hourly: "hour", weekly: "week", daily: "day" };

export function parseHimalayas(json: unknown): RawPosting[] {
  return himalayasSchema.parse(json).jobs.map((j) => ({
    source: "himalayas",
    sourceJobId: j.guid,
    title: j.title,
    company: j.companyName,
    locations: j.locationRestrictions?.length ? j.locationRestrictions : ["Worldwide"],
    isRemote: true, // Himalayas lists remote jobs only
    employmentRaw: j.employmentType,
    description: htmlToText(j.description ?? j.excerpt ?? ""),
    applyUrl: j.applicationLink, // unchanged, as their terms require
    postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null,
    salary: j.minSalary || j.maxSalary ? { min: j.minSalary ?? null, max: j.maxSalary ?? null, currency: j.currency ?? null, period: PERIOD[(j.salaryPeriod ?? "").toLowerCase()] ?? null, source: "posted" } : null,
    applyPriority: 1,
    raw: { attribution: "Himalayas", link: j.guid },
    extra: { deadline: j.expiryDate ? new Date(j.expiryDate * 1000).toISOString().slice(0, 10) : null },
  }));
}

async function pollHimalayas(source: HarvestSource, http: HttpGet): Promise<PollResult> {
  const country = source.handle.split(":")[1] || "IN";
  const lastPub = Number(source.cursor.lastPub ?? 0);
  const postings: RawPosting[] = [];
  let newest = lastPub;
  // Newest first; stop at the first page with nothing newer than last time (3 pages at most).
  for (let page = 1; page <= 3; page++) {
    const json = await getJson(http, `https://himalayas.app/jobs/api/search?country=${encodeURIComponent(country)}&sort=recent&page=${page}`);
    const jobs = parseHimalayas(json);
    const fresh = jobs.filter((j) => (j.postedAt ? Date.parse(j.postedAt) / 1000 : 0) > lastPub);
    postings.push(...fresh);
    for (const j of fresh) newest = Math.max(newest, j.postedAt ? Date.parse(j.postedAt) / 1000 : 0);
    if (fresh.length < jobs.length || jobs.length === 0) break;
  }
  return { httpStatus: 200, posts: [], postings, cursor: { ...source.cursor, lastPub: newest }, candidates: [], boards: [], unchanged: postings.length === 0 };
}

// ── Remote OK ───────────────────────────────────────────
const remoteOkJob = z.object({
  id: z.union([z.string(), z.number()]),
  epoch: z.number().nullish(),
  date: z.string().nullish(),
  company: z.string(),
  position: z.string(),
  description: z.string().nullish(),
  location: z.string().nullish(),
  salary_min: z.number().nullish(),
  salary_max: z.number().nullish(),
  url: z.string(),
});

export function parseRemoteOk(json: unknown): RawPosting[] {
  const items = z.array(z.unknown()).parse(json);
  // The first element is the legal notice, not a job.
  return items.flatMap((x) => {
    const j = remoteOkJob.safeParse(x);
    if (!j.success) return [];
    const d = j.data;
    return [
      {
        source: "remoteok" as const,
        sourceJobId: String(d.id),
        title: d.position,
        company: d.company,
        locations: [d.location || "Worldwide"],
        isRemote: true,
        description: htmlToText(d.description ?? ""),
        applyUrl: d.url, // links back to the Remote OK job, as their terms require
        postedAt: d.date ?? (d.epoch ? new Date(d.epoch * 1000).toISOString() : null),
        salary: d.salary_min || d.salary_max ? { min: d.salary_min || null, max: d.salary_max || null, currency: "USD", period: "year", source: "posted" as const } : null,
        applyPriority: 1,
        raw: { attribution: "Remote OK", link: d.url },
      } satisfies RawPosting,
    ];
  });
}

async function pollRemoteOk(source: HarvestSource, http: HttpGet): Promise<PollResult> {
  const last = String(source.cursor.lastDate ?? "");
  const postings = parseRemoteOk(await getJson(http, "https://remoteok.com/api")).filter((p) => (p.postedAt ?? "") > last);
  const lastDate = postings.reduce((m, p) => ((p.postedAt ?? "") > m ? (p.postedAt ?? "") : m), last);
  return { httpStatus: 200, posts: [], postings, cursor: { ...source.cursor, lastDate }, candidates: [], boards: [], unchanged: postings.length === 0 };
}

// ── HN "Ask HN: Who is hiring?" ─────────────────────────
const hnSearch = z.object({ hits: z.array(z.object({ objectID: z.string(), title: z.string().nullish(), created_at_i: z.number() })) });
const hnItem = z.object({
  id: z.number(),
  children: z.array(z.object({ id: z.number(), text: z.string().nullish(), created_at_i: z.number(), parent_id: z.number().nullish() })),
});

export function hnCommentsToPosts(json: unknown, after: number): CapturedPost[] {
  const story = hnItem.parse(json);
  return story.children
    .filter((c) => c.text && c.created_at_i > after)
    .map((c) => ({
      externalId: String(c.id),
      url: `https://news.ycombinator.com/item?id=${c.id}`,
      postedAt: new Date(c.created_at_i * 1000).toISOString(),
      text: readableText(htmlToText((c.text ?? "").replace(/<p>/gi, "\n"))).slice(0, 6_000),
      imageUrls: [],
      links: [...new Set(hrefs(c.text ?? "").map((l) => l.url))].slice(0, 12),
    }));
}

async function pollHn(source: HarvestSource, http: HttpGet): Promise<PollResult> {
  const search = hnSearch.parse(await getJson(http, "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=5"));
  const story = search.hits.find((h) => /^ask hn: who is hiring\?/i.test(h.title ?? ""));
  if (!story) return { httpStatus: 200, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], unchanged: true };
  const sameStory = source.cursor.storyId === story.objectID;
  const after = sameStory ? Number(source.cursor.lastAt ?? 0) : 0;
  const posts = hnCommentsToPosts(await getJson(http, `https://hn.algolia.com/api/v1/items/${story.objectID}`), after);
  const lastAt = Math.max(after, ...posts.map((p) => Date.parse(p.postedAt ?? "") / 1000));
  return { httpStatus: 200, posts, postings: [], cursor: { storyId: story.objectID, lastAt }, candidates: [], boards: [], unchanged: posts.length === 0 };
}

/** Aggregator handles: "himalayas:IN", "remoteok", "hn:whoishiring". */
export async function pollApi(source: HarvestSource, http: HttpGet): Promise<PollResult> {
  const name = source.handle.split(":")[0];
  if (name === "himalayas") return pollHimalayas(source, http);
  if (name === "remoteok") return pollRemoteOk(source, http);
  if (name === "hn") return pollHn(source, http);
  throw new Error(`unknown aggregator ${source.handle}`);
}

/** HN is global: its posts must mention India or worldwide remote before any AI reads them. */
export const needsIndiaRelevance = (source: Pick<HarvestSource, "kind" | "handle">) => source.kind === "aggregator_api" && source.handle.startsWith("hn:");
