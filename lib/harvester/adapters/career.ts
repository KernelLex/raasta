import { createHash } from "node:crypto";
import { boardFromUrl } from "@/lib/jobs/discover-boards";
import { htmlToText } from "@/lib/jobs/text";
import type { RawPosting } from "@/lib/jobs/types";
import type { HttpGet } from "../http";
import { hrefs } from "../links";
import type { BoardHint, HarvestSource, PollResult } from "../types";

/**
 * Employer careers pages (BUILD.md §9A.2 career_page): `schema.org/JobPosting` JSON-LD first; otherwise find the
 * ATS behind the page (embed scripts, iframes, links) and turn the source into that board. No headless browser
 * on the free plan: pages that need JavaScript and have neither are left alone. robots.txt is respected.
 */
type Json = Record<string, unknown>;
const asArray = <T>(v: T | T[] | null | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch {
      // Broken JSON-LD is common; skip it.
    }
  }
  return out;
}

function flattenLd(node: unknown): Json[] {
  if (Array.isArray(node)) return node.flatMap(flattenLd);
  if (!node || typeof node !== "object") return [];
  const n = node as Json;
  return [n, ...flattenLd(n["@graph"]), ...(n.itemListElement ? flattenLd(asArray(n.itemListElement as unknown[]).map((x) => (x as Json)?.item ?? x)) : [])];
}

const isJobPosting = (n: Json) => asArray(n["@type"] as string | string[]).some((t) => t === "JobPosting");

function placeOf(loc: unknown): string {
  const l = (loc ?? {}) as Json;
  const a = (l.address ?? {}) as Json;
  const country = typeof a.addressCountry === "object" ? str((a.addressCountry as Json).name) : str(a.addressCountry);
  return [str(a.addressLocality), str(a.addressRegion), country].filter(Boolean).join(", ");
}

export function jobPostingsFromHtml(html: string, pageUrl: string): RawPosting[] {
  const postings = jsonLdBlocks(html).flatMap(flattenLd).filter(isJobPosting);
  return postings.flatMap((p) => {
    const title = htmlToText(str(p.title));
    if (!title) return [];
    const org = (p.hiringOrganization ?? {}) as Json;
    const url = str(p.url) || pageUrl;
    const remote = str(p.jobLocationType).toUpperCase() === "TELECOMMUTE";
    const salary = (p.baseSalary ?? {}) as Json;
    const value = (salary.value ?? {}) as Json;
    const unit = str(value.unitText).toLowerCase();
    const id = str((p.identifier as Json | undefined)?.value) || str(p.identifier) || createHash("sha1").update(`${url}|${title}`).digest("hex").slice(0, 24);
    const min = Number(value.minValue ?? value.value) || null;
    const max = Number(value.maxValue ?? value.value) || null;
    return [
      {
        source: "career_page" as const,
        sourceJobId: id,
        title,
        company: str(org.name) || new URL(pageUrl).hostname.replace(/^(www|careers|jobs)\./, ""),
        locations: [...asArray(p.jobLocation).map(placeOf), ...asArray(p.applicantLocationRequirements).map((r) => str((r as Json).name))].filter(Boolean),
        isRemote: remote,
        employmentRaw: asArray(p.employmentType as string | string[]).join(" "),
        description: htmlToText(str(p.description)).slice(0, 20_000),
        applyUrl: url,
        postedAt: str(p.datePosted) || null,
        salary: min || max ? { min, max, currency: str(salary.currency) || null, period: unit === "year" ? "year" : unit === "month" ? "month" : unit === "hour" ? "hour" : null, source: "posted" as const } : null,
        companyDomain: new URL(pageUrl).hostname.replace(/^www\./, ""),
        applyPriority: 3, // the employer's own site
        raw: { url },
        extra: { deadline: /^\d{4}-\d{2}-\d{2}/.test(str(p.validThrough)) ? str(p.validThrough).slice(0, 10) : null },
      } satisfies RawPosting,
    ];
  });
}

/** The ATS boards a careers page embeds or links to. */
export function atsBoardsInHtml(html: string, pageUrl: string): BoardHint[] {
  const urls = [
    ...hrefs(html, pageUrl).map((l) => l.url),
    ...[...html.matchAll(/<(?:iframe|script)[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]),
    ...[...html.matchAll(/https?:\/\/(?:boards|job-boards)\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([a-z0-9_-]+)/gi)].map((m) => `https://boards.greenhouse.io/${m[1]}`),
  ];
  const seen = new Map<string, BoardHint>();
  for (const u of urls) {
    const b = boardFromUrl(u);
    if (b) seen.set(`${b.ats}:${b.token}`, { ats: b.ats, token: b.token });
  }
  return [...seen.values()];
}

export async function pollCareerPage(source: HarvestSource, http: HttpGet, robotsAllows: (url: string) => Promise<boolean>): Promise<PollResult> {
  if (!(await robotsAllows(source.handle))) {
    return { httpStatus: null, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], status: "blocked" };
  }
  const res = await http(source.handle, { accept: "text/html" });
  if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  const hash = createHash("sha1").update(res.text).digest("hex");
  if (hash === source.cursor.hash) return { httpStatus: 200, posts: [], postings: [], cursor: source.cursor, candidates: [], boards: [], unchanged: true };

  const postings = jobPostingsFromHtml(res.text, res.url);
  const boards = postings.length ? [] : atsBoardsInHtml(res.text, res.url);
  return {
    httpStatus: 200,
    posts: [],
    postings,
    cursor: { ...source.cursor, hash },
    candidates: [],
    boards,
    // A page that is really an ATS board becomes that board (crawled nightly) and stops being polled here.
    status: boards.length ? "converted" : undefined,
  };
}
