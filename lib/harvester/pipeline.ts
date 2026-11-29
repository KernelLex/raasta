import { AIOutputError, ProviderDisabledError, QuotaExceededError } from "@/lib/ai/errors";
import type { RunDeps } from "@/lib/ai/run";
import { linksForJob, runPostExtract, type PostExtract, type PostJob } from "@/lib/ai/tasks/post-extract";
import { runScamJudge } from "@/lib/ai/tasks/scam-judge";
import { boardFromUrl } from "@/lib/jobs/discover-boards";
import { classifyJobUrl } from "@/lib/jobs/external-url";
import { parseLocation } from "@/lib/jobs/location";
import { seniorityFromTitle } from "@/lib/jobs/text";
import { normalizePosting, type NormalizedJob, type RawPosting, type SourceName } from "@/lib/jobs/types";
import { canonicalizeSkills } from "@/lib/skills/canonical";
import type { HttpGet } from "./http";
import { canonicalUrl, classifyLink, isEmployerLink, LISTING_SITES, outboundApplyLinks, shouldResolve, type LinkKind } from "./links";
import { prefilter } from "./prefilter";
import { reasonsFor, ruleLabel, scoreScam, type Verification } from "./scam";
import type { HarvestStore, StoredPost } from "./store";
import { scrubForDisplay } from "./text";
import type { BoardHint, Candidate, SourceKind } from "./types";

/**
 * Processing pipeline for harvested posts (BUILD.md §9A.4), cheapest path first:
 *   1. repost of something already read → sightings only (no AI)
 *   2. keyword prefilter → filtered_out (no AI)
 *   3. every job link is an employer-ATS job → read it from the ATS API (no AI)
 *   4. otherwise Groq reads the post (free plan, D-024) → per job: resolve links → official listing → scam score
 *      → merge (ingest_jobs) → sightings.
 * The store and network are injected, so tests run the real logic against fixtures.
 */

export type SourceInfo = {
  kind: SourceKind;
  handle: string;
  /** Where a job was seen, for seen_count: "telegram:freshersdunia", "feed:freshersnow.com", "hn". */
  place: string;
  /** jobs.source for jobs read from this source's posts. */
  jobSource: SourceName;
  /** Global sources (HN) must mention India or worldwide remote before any AI reads them. */
  requireIndiaRelevance: boolean;
  /** Every post is a job ad by definition (HN "Who is hiring?"), so the prefilter only checks relevance. */
  hiringThread?: boolean;
  /** Country assumed when an India-focused channel names no place. */
  countryHint: string | null;
  label: string;
};

export type PipelineDeps = {
  store: HarvestStore;
  http: HttpGet;
  robots: (url: string) => Promise<boolean>;
  /** One posting from an employer ATS's public API (lib/jobs/external.ts fetchAtsPosting). */
  fetchAts: (ats: "greenhouse" | "lever" | "ashby", token: string, jobId: string) => Promise<RawPosting>;
  /** AI deps with Groq wired, or null when the harvester's AI is off (no key, flag off, budget used up). */
  run: RunDeps | null;
  countries: string[];
  aggregatorHosts: Set<string>;
  sourceInfo: (sourceId: string | null) => Promise<SourceInfo>;
};

export function describeSource(kind: SourceKind, handle: string, countryHint: string | null): SourceInfo {
  const host = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      return u;
    }
  };
  if (kind === "telegram_public") return { kind, handle, place: `telegram:${handle}`, jobSource: "telegram", requireIndiaRelevance: false, countryHint: countryHint ?? "IN", label: `the Telegram channel @${handle}` };
  if (kind === "blog_feed") return { kind, handle, place: `feed:${host(handle)}`, jobSource: "feed", requireIndiaRelevance: false, countryHint: countryHint ?? "IN", label: `the job blog ${host(handle)}` };
  if (kind === "career_page") return { kind, handle, place: `career:${host(handle)}`, jobSource: "career_page", requireIndiaRelevance: false, countryHint, label: `the careers page ${host(handle)}` };
  const name = handle.split(":")[0];
  return { kind, handle, place: name, jobSource: name === "hn" ? "hn" : (name as SourceName), requireIndiaRelevance: name === "hn", hiringThread: name === "hn", countryHint: null, label: name === "hn" ? 'Hacker News "Who is hiring?"' : name };
}

// ── 1–3: triage (no AI) ────────────────────────────────
export type TriageOutcome = "duplicate" | "filtered_out" | "done" | "queued_ai";

const CHANNEL_KINDS: LinkKind[] = ["telegram", "whatsapp", "social"];

export async function triagePost(deps: PipelineDeps, post: StoredPost): Promise<{ outcome: TriageOutcome; jobs: number }> {
  const src = await deps.sourceInfo(post.source_id);
  const text = post.text ?? "";

  const earlier = await deps.store.earlierWithHash(post.content_hash, post.id);
  if (earlier) {
    if (earlier.jobIds.length) await deps.store.recordSightings(earlier.jobIds.map((job_id) => ({ job_id, raw_post_id: post.id, source_id: post.source_id, place: src.place })));
    await deps.store.setStage(post.id, "duplicate", { extraction: { of: earlier.id } });
    return { outcome: "duplicate", jobs: earlier.jobIds.length };
  }

  const pf = prefilter(text, { requireIndiaRelevance: src.requireIndiaRelevance, hiringThread: src.hiringThread });
  if (!pf.pass) {
    await deps.store.setStage(post.id, "filtered_out", { error: pf.reason });
    return { outcome: "filtered_out", jobs: 0 };
  }

  // Direct path: when every job link in the post is an employer-ATS job we can read, no model is needed.
  const jobLinks = post.links.filter((l) => !CHANNEL_KINDS.includes(classifyLink(l)));
  const atsLinks = jobLinks.map((l) => ({ l, k: classifyJobUrl(l) })).filter((x) => x.k.kind === "ats");
  if (atsLinks.length && atsLinks.length === jobLinks.length) {
    const ids: string[] = [];
    for (const { k } of atsLinks.slice(0, 5)) {
      if (k.kind !== "ats") continue;
      const got = await ingestAtsJob(deps, src, post, k.ats, k.token, k.jobId);
      if (got) ids.push(got);
    }
    if (ids.length) {
      await sightingsForCopies(deps, post.content_hash, ids);
      await deps.store.setStage(post.id, "done", { extraction: { jobs: ids.length, direct: true } });
      return { outcome: "done", jobs: ids.length };
    }
  }
  await deps.store.setStage(post.id, "queued_ai");
  return { outcome: "queued_ai", jobs: 0 };
}

/** Reads one employer-ATS job and records this post as a sighting of it. Returns the job id. */
async function ingestAtsJob(deps: PipelineDeps, src: SourceInfo, post: StoredPost, ats: "greenhouse" | "lever" | "ashby", token: string, jobId: string): Promise<string | null> {
  let posting: RawPosting;
  try {
    posting = await deps.fetchAts(ats, token, jobId);
  } catch {
    return null; // closed or unreachable: the model path may still find it
  }
  const normalized = normalizePosting(posting, deps.countries);
  await deps.store.addBoards([{ ats, token, company: posting.company }], `harvester:${src.place}`);
  if (!normalized) return null;
  const [res] = await deps.store.ingestJobs([normalized]);
  if (!res?.id) return null;
  await deps.store.recordSightings([{ job_id: res.id, raw_post_id: post.id, source_id: post.source_id, place: src.place }]);
  return res.id;
}

/** Copies of a post (same hash) that arrived before it was read get their sightings now. */
async function sightingsForCopies(deps: PipelineDeps, hash: string, jobIds: string[]) {
  const copies = await deps.store.duplicatesOf(hash);
  const rows = [];
  for (const c of copies) {
    const info = await deps.sourceInfo(c.source_id);
    for (const job_id of jobIds) rows.push({ job_id, raw_post_id: c.id, source_id: c.source_id, place: info.place });
  }
  await deps.store.recordSightings(rows);
}

// ── 4: reading a post (Groq) ───────────────────────────
export type ReadOutcome = { status: "done" | "not_job" | "failed" | "retry" | "stop"; jobs: number; tokens: number; candidates: Candidate[] };

const MAX_LINK_FETCHES_PER_JOB = 3;

export async function readPost(deps: PipelineDeps, post: StoredPost): Promise<ReadOutcome> {
  if (!deps.run) return { status: "stop", jobs: 0, tokens: 0, candidates: [] };
  const src = await deps.sourceInfo(post.source_id);
  let extract: PostExtract;
  let tokens = 0;
  try {
    const res = await runPostExtract({ text: post.text ?? "", links: post.links, postedAt: post.posted_at, sourceLabel: src.label }, deps.run);
    extract = res.output;
    tokens = res.usage.inputTokens + res.usage.outputTokens;
  } catch (err) {
    // Out of free allowance or no provider: stop this run, the post waits.
    if (err instanceof QuotaExceededError || err instanceof ProviderDisabledError || (err as { status?: number }).status === 429) return { status: "stop", jobs: 0, tokens, candidates: [] };
    const attempts = post.attempts + 1;
    const give = err instanceof AIOutputError ? attempts >= 2 : attempts >= 3;
    await deps.store.setStage(post.id, give ? "failed" : "queued_ai", { attempts, error: err instanceof Error ? err.name : "error" });
    return { status: give ? "failed" : "retry", jobs: 0, tokens, candidates: [] };
  }

  if (!extract.is_job_post || !extract.jobs.length) {
    await deps.store.setStage(post.id, "not_job", { extraction: { jobs: 0 } });
    return { status: "not_job", jobs: 0, tokens, candidates: [] };
  }

  const ids: string[] = [];
  const candidates: Candidate[] = [];
  for (const [i, job] of extract.jobs.slice(0, 12).entries()) {
    const r = await handleJob(deps, src, post, job, i, extract.link_hidden);
    if (r?.jobId) ids.push(r.jobId);
    if (r?.tokens) tokens += r.tokens;
    candidates.push(...(r?.candidates ?? []));
  }
  await sightingsForCopies(deps, post.content_hash, ids);
  await deps.store.setStage(post.id, "done", { extraction: { jobs: ids.length, read: extract.jobs.length } });
  return { status: "done", jobs: ids.length, tokens, candidates };
}

type ResolvedLink = { url: string; kind: LinkKind };

/**
 * Where a job's links really lead (§9A.4 step 4): shorteners and unknown sites are followed, job-blog articles are
 * opened (robots.txt permitting) for their outbound employer link. Banned sites are never fetched.
 */
export async function resolveJobLinks(deps: PipelineDeps, links: string[], company: string): Promise<ResolvedLink[]> {
  const ctx = { company, aggregatorHosts: deps.aggregatorHosts };
  const out: ResolvedLink[] = [];
  let fetches = 0;
  for (const link of links.slice(0, 4)) {
    let url = link;
    let kind = classifyLink(url, ctx);
    if (shouldResolve(kind) && fetches < MAX_LINK_FETCHES_PER_JOB) {
      try {
        fetches++;
        const res = await deps.http(url, { method: kind === "shortener" ? "HEAD" : "GET", maxBytes: 200_000 });
        url = res.url;
        kind = classifyLink(url, ctx);
      } catch {
        // unreachable or blocked: keep the link as it was
      }
    }
    if (kind === "aggregator" && fetches < MAX_LINK_FETCHES_PER_JOB) {
      try {
        if (await deps.robots(url)) {
          fetches++;
          const res = await deps.http(url, { accept: "text/html", maxBytes: 1_500_000 });
          if (res.status === 200) for (const o of outboundApplyLinks(res.text, res.url, company)) out.push({ url: o, kind: classifyLink(o, ctx) });
        }
      } catch {
        // keep the article itself as the fallback link
      }
    }
    out.push({ url, kind });
  }
  // Best first: employer ATS job, other employer links, forms, unknown sites, aggregators. Banned links stay last.
  const rank: Record<LinkKind, number> = { ats_job: 0, ats: 1, employer_site: 2, form: 3, other: 4, aggregator: 5, shortener: 6, social: 7, telegram: 8, whatsapp: 9, banned: 10 };
  const seen = new Set<string>();
  return out.filter((l) => (seen.has(l.url) ? false : (seen.add(l.url), true))).sort((a, b) => rank[a.kind] - rank[b.kind]);
}

const validDate = (s: string | null) => {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const days = (d.getTime() - Date.now()) / 86_400_000;
  return days > -30 && days < 400 ? s : null;
};
const years = (n: number | null) => (n !== null && n >= 0 && n <= 50 ? n : null);
const PERIODS = new Set(["year", "month", "hour"]);

/** The extraction of one role → our job shape. Pure; exported for tests. */
export function postingFromExtract(src: SourceInfo, post: StoredPost, job: PostJob, index: number, applyUrl: string, employerDirect: boolean): RawPosting {
  const skills = canonicalizeSkills(job.skills);
  const eligibility = job.batches.length || job.branches.length || job.degrees.length || job.min_cgpa ? { batches: job.batches, branches: job.branches, degrees: job.degrees, min_cgpa: job.min_cgpa } : null;
  const ymin = years(job.experience_min_years);
  const ymax = years(job.experience_max_years);
  const seniority = seniorityFromTitle(job.role) ?? (job.employment_type === "intern" ? "intern" : ymax !== null && ymax <= 2 ? "entry" : null);
  const pay = job.pay_min || job.pay_max ? { min: job.pay_min, max: job.pay_max, currency: job.pay_currency, period: PERIODS.has(job.pay_period) ? job.pay_period : null, source: "posted" as const } : null;
  const lines = [
    job.summary,
    eligibility?.batches.length ? `Batches: ${eligibility.batches.join(", ")}` : "",
    eligibility?.degrees.length ? `Degrees: ${eligibility.degrees.join(", ")}` : "",
    job.pay_text ? `Pay: ${job.pay_text}` : "",
  ].filter(Boolean);
  const locations = job.locations.length ? job.locations : job.work_mode === "remote" ? ["Remote"] : src.countryHint === "IN" ? ["India"] : [];
  return {
    source: src.jobSource,
    sourceJobId: `${post.source_id ?? "x"}:${post.external_id}:${index}`,
    title: job.role,
    company: job.company,
    locations,
    isRemote: job.work_mode === "remote",
    workplace: job.work_mode === "unknown" ? null : job.work_mode,
    employmentRaw: job.employment_type === "unknown" ? null : job.employment_type.replace("_", " "),
    description: `${lines.join("\n")}\n\nFrom the original post:\n${scrubForDisplay(post.text ?? "")}`.slice(0, 8_000),
    applyUrl,
    postedAt: post.posted_at,
    salary: pay,
    // 2 = a direct apply link (the badge comes from verification); employer-ATS rows (3) come from the ATS itself.
    applyPriority: employerDirect ? 2 : 1,
    raw: { post: post.url, attribution: src.label },
    extra: {
      place: src.place,
      eligibility,
      deadline: validDate(job.deadline),
      years_min: ymin,
      years_max: ymax,
      // Same shape as jd_extract, so the paid requirement extraction never runs for harvested jobs (D-024).
      req: {
        must_have_skills: skills,
        nice_to_have_skills: [],
        years_min: ymin,
        years_max: ymax,
        seniority: seniority ?? "unknown",
        employment_type: job.employment_type,
        responsibilities: [],
        keywords: skills,
        education_req: job.degrees.join(", "),
        work_auth_notes: "",
        salary_in_text: job.pay_text,
        eligibility: eligibility ?? { batches: [], branches: [], degrees: [], min_cgpa: null },
      },
    },
  };
}

async function handleJob(
  deps: PipelineDeps,
  src: SourceInfo,
  post: StoredPost,
  job: PostJob,
  index: number,
  linkHidden: boolean,
): Promise<{ jobId: string | null; tokens: number; candidates: Candidate[] } | null> {
  if (!job.role.trim()) return null;
  const resolved = await resolveJobLinks(deps, linksForJob(job, post.links), job.company);
  const candidates = blogCandidates(resolved, deps.aggregatorHosts, src);
  const boards: BoardHint[] = resolved.flatMap((l) => {
    const b = boardFromUrl(l.url);
    return b ? [{ ...b, company: job.company }] : [];
  });
  if (boards.length) await deps.store.addBoards(boards, `harvester:${src.place}`);

  // 1) A specific employer-ATS job: read it from the ATS (the most official copy there is).
  for (const l of resolved.filter((x) => x.kind === "ats_job")) {
    const k = classifyJobUrl(l.url);
    if (k.kind !== "ats") continue;
    const id = await ingestAtsJob(deps, src, post, k.ats, k.token, k.jobId);
    if (id) return { jobId: id, tokens: 0, candidates };
  }

  // 2) No employer link (or a hidden one, "comment LINK"): find the employer's own listing (§9A.4 step 5).
  const employer = resolved.find((l) => isEmployerLink(l.kind));
  const city = parseLocation(job.locations[0] ?? "").city;
  if (!employer || linkHidden) {
    const official = await deps.store.findOfficial(job.company, job.role, city);
    if (official && official.score >= 0.5) {
      await deps.store.recordSightings([{ job_id: official.id, raw_post_id: post.id, source_id: post.source_id, place: src.place }]);
      return { jobId: official.id, tokens: 0, candidates };
    }
  }

  // 3) A job of its own, from the post.
  const best = employer ?? resolved.find((l) => l.kind === "form" || l.kind === "other" || l.kind === "aggregator") ?? null;
  // Tracking parameters a blog added (utm_source=…) are dropped from links we show.
  const applyUrl = best ? (canonicalUrl(best.url) ?? best.url) : post.url;
  if (!applyUrl) return null;
  const posting = postingFromExtract(src, post, job, index, applyUrl, Boolean(employer));
  const normalized = normalizePosting(posting, deps.countries);
  if (!normalized) return null; // not in a country anyone wants

  const verdict = await judge(deps, post, job, resolved.map((l) => l.kind));
  const v = verdict.verdict;
  // A likely scam is kept apart from every real job (ingest_jobs gives it its own row), so copying a real
  // listing can neither hide it nor add to its "posted in N places".
  const item: NormalizedJob = v.verification === "likely_scam" ? { ...normalized, verification: "likely_scam", scam_score: v.scam_score, scam_reasons: v.scam_reasons } : normalized;
  const [res] = await deps.store.ingestJobs([item]);
  if (!res?.id) return null;
  const employerHost = employer && employer.kind === "employer_site" ? new URL(employer.url).hostname.replace(/^www\./, "") : null;
  const companyId = await deps.store.upsertCompany(job.company, employerHost, boards[0] ?? null);
  await deps.store.setVerdict(res.id, { ...v, official_url: employer ? applyUrl : null, company_id: companyId }, res.created);
  await deps.store.recordSightings([{ job_id: res.id, raw_post_id: post.id, source_id: post.source_id, place: src.place }]);
  return { jobId: res.id, tokens: verdict.tokens, candidates };
}

/** Rules first; the borderline band goes to scam_judge on Groq when available (§9A.5). */
async function judge(deps: PipelineDeps, post: StoredPost, job: PostJob, linkKinds: LinkKind[]) {
  const inr = (job.pay_currency ?? "").toUpperCase() === "INR";
  const evidence = scoreScam({
    text: post.text ?? "",
    company: job.company,
    employmentType: job.employment_type,
    linkKinds,
    payInrYearMax: inr && job.pay_period === "year" ? job.pay_max : null,
    stipendInrMonthMax: inr && job.pay_period === "month" ? job.pay_max : null,
  });
  let label = ruleLabel(evidence);
  let tokens = 0;
  let reasons = reasonsFor(evidence.flags);
  if (label === "borderline") {
    label = "suspicious";
    if (deps.run) {
      try {
        const res = await runScamJudge({ text: post.text ?? "", company: job.company, role: job.role, flags: evidence.flags, employerLink: evidence.employerLink }, deps.run);
        tokens = res.usage.inputTokens + res.usage.outputTokens;
        label = res.output.label === "legit" ? "unverified" : res.output.label;
        if (res.output.reasons.length) reasons = reasonsFor(res.output.reasons);
        if (res.output.label === "legit") reasons = [];
      } catch {
        // No judge available: the rules' "suspicious" stands.
      }
    }
  }
  const verification = label as Verification;
  return { verdict: { verification, scam_score: evidence.score, scam_reasons: verification === "verified_official" ? [] : reasons }, tokens };
}

/** Job blogs we don't follow yet, found through their articles: candidates for a blog_feed source (§9A.3). */
function blogCandidates(resolved: ResolvedLink[], followed: Set<string>, src: SourceInfo): Candidate[] {
  const out = new Map<string, Candidate>();
  for (const l of resolved) {
    if (l.kind !== "aggregator") continue;
    const host = new URL(l.url).hostname.replace(/^www\./, "");
    if (followed.has(host) || LISTING_SITES.some((d) => host === d || host.endsWith(`.${d}`))) continue;
    out.set(host, { kind: "blog_feed", handle: `https://${host}/feed/`, discoveredFrom: src.place });
  }
  return [...out.values()];
}
