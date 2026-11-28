import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunDeps } from "@/lib/ai/run";
import { runAI } from "@/lib/ai/run";
import { runExternalJobFetch, runExternalJobParse } from "@/lib/ai/tasks/external-job";
import { jdExtractRequest, jdExtractSchema } from "@/lib/ai/tasks/jd-extract";
import { canonicalizeSkills, findSkillsInText } from "@/lib/skills/canonical";
import type { Database, Json } from "@/lib/supabase/database.types";
import { classifyJobUrl } from "./external-url";
import { parseLocation } from "./location";
import { politeFetchJson, type FetchJson } from "./pipeline";
import { parseAshby, parseGreenhouse, parseLever } from "./sources/ats";
import { cleanCompanyName, employmentFrom, seniorityFromTitle } from "./text";
import type { RawPosting } from "./types";

type Admin = SupabaseClient<Database>;

export class ExternalJobError extends Error {
  readonly userMessage: string;
  constructor(userMessage: string) {
    super(userMessage);
    this.name = "ExternalJobError";
    this.userMessage = userMessage;
  }
}

/** One posting straight from an employer ATS's public API (BUILD.md §9.6). */
export async function fetchAtsPosting(ats: "greenhouse" | "lever" | "ashby", token: string, jobId: string, fetchJson: FetchJson = politeFetchJson): Promise<RawPosting> {
  if (ats === "greenhouse") {
    const [job, board] = await Promise.all([
      fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs/${encodeURIComponent(jobId)}`),
      fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}`).catch(() => ({ name: token })),
    ]);
    return parseGreenhouse({ jobs: [job] }, token, (board as { name?: string }).name ?? token)[0];
  }
  if (ats === "lever") {
    const job = await fetchJson(`https://api.lever.co/v0/postings/${encodeURIComponent(token)}/${encodeURIComponent(jobId)}?mode=json`);
    return parseLever([job], token, token)[0];
  }
  const board = (await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}?includeCompensation=true`)) as { jobs?: { id: string }[] };
  const job = board.jobs?.find((j) => j.id === jobId);
  if (!job) throw new ExternalJobError("That job isn't listed any more.");
  return parseAshby({ jobs: [job] }, token, token)[0];
}

/** pageUrl: where pasted/page text came from (the extension sends the page it read), used as the apply link. */
export type AddExternalInput = { userId: string; url?: string; text?: string; pageUrl?: string };

/**
 * URL (ATS API or web_fetch) or pasted text → a private job (added_by = user) with extracted requirements,
 * ready to tailor. Runs with the secret key (Inngest), since users can't write the jobs table.
 */
export async function addExternalJob(admin: Admin, input: AddExternalInput, deps: { run: RunDeps; fetchJson?: FetchJson; progress?: (pct: number, msg: string) => Promise<void> }): Promise<string> {
  const progress = deps.progress ?? (async () => {});
  let posting: { title: string; company: string; location: string; employmentRaw: string; description: string; applyUrl: string | null; atsType: string | null; atsToken: string | null; priority: number; postedAt: string | null };

  if (input.url) {
    let kind = classifyJobUrl(input.url);
    // Company careers sites often wrap Greenhouse (…/opportunity/123?gh_jid=123): find the board from crawled jobs.
    const ghJid = kind.kind === "web" ? new URL(input.url).searchParams.get("gh_jid") : null;
    if (ghJid && /^\d+$/.test(ghJid)) {
      const { data: known } = await admin.from("jobs").select("ats_board_token").eq("ats_type", "greenhouse").eq("source_job_id", ghJid).not("ats_board_token", "is", null).limit(1).maybeSingle();
      if (known?.ats_board_token) kind = { kind: "ats", ats: "greenhouse", token: known.ats_board_token, jobId: ghJid };
    }
    if (kind.kind === "invalid") throw new ExternalJobError("That doesn't look like a web link.");
    if (kind.kind === "banned") throw new ExternalJobError("We don't read LinkedIn, Indeed, Naukri or Glassdoor pages. Copy the job description from the page and paste it here instead.");
    await progress(20, "Reading the job page…");
    if (kind.kind === "ats") {
      try {
        const p = await fetchAtsPosting(kind.ats, kind.token, kind.jobId, deps.fetchJson);
        posting = { title: p.title, company: p.company, location: p.locations.join(" | "), employmentRaw: p.employmentRaw ?? "", description: p.description, applyUrl: p.applyUrl, atsType: kind.ats, atsToken: kind.token, priority: 3, postedAt: p.postedAt ?? null };
      } catch (err) {
        if (err instanceof ExternalJobError) throw err;
        throw new ExternalJobError("We couldn't open that job. It may have closed. You can paste the job text instead.");
      }
    } else {
      const res = await runExternalJobFetch(input.url, input.userId, deps.run);
      if (!res.output.is_job_posting || !res.output.title || res.output.description.length < 100) {
        throw new ExternalJobError("We couldn't read a job posting on that page (some sites need JavaScript or block reading). Paste the job text instead.");
      }
      posting = { title: res.output.title, company: res.output.company, location: res.output.location, employmentRaw: res.output.employment_type, description: res.output.description, applyUrl: res.output.apply_url || input.url, atsType: null, atsToken: null, priority: 1, postedAt: null };
    }
  } else if (input.text && input.text.trim().length >= 100) {
    await progress(20, "Reading the job description…");
    const res = await runExternalJobParse(input.text, input.userId, deps.run);
    if (!res.output.is_job_posting || !res.output.title) throw new ExternalJobError("That text doesn't look like a job description. Paste the whole posting.");
    posting = { title: res.output.title, company: res.output.company || "Unknown company", location: res.output.location, employmentRaw: res.output.employment_type, description: res.output.description || input.text, applyUrl: input.pageUrl || res.output.apply_url || null, atsType: null, atsToken: null, priority: 1, postedAt: null };
  } else {
    throw new ExternalJobError("Paste a link or the full job description (at least a few sentences).");
  }

  await progress(55, "Pulling out the requirements…");
  const company = cleanCompanyName(posting.company);
  const req = await runAI({ task: "jd_extract", userId: input.userId, schema: jdExtractSchema, request: jdExtractRequest({ title: posting.title, company, description: posting.description }) }, deps.run);
  const loc = parseLocation(posting.location);
  const skills = canonicalizeSkills([...req.output.must_have_skills, ...req.output.nice_to_have_skills, ...findSkillsInText(`${posting.title}\n${posting.description}`)]);
  const el = req.output.eligibility;
  const key = createHash("sha1").update((input.url ?? input.pageUrl)?.split("?")[0] ?? posting.description.slice(0, 2000)).digest("hex");

  await progress(80, "Saving the job…");
  const { data, error } = await admin
    .from("jobs")
    .upsert(
      {
        source: "user",
        source_job_id: key,
        dedupe_key: `user:${input.userId}:${key}`,
        added_by: input.userId,
        title: posting.title,
        company,
        country: loc.country,
        city: loc.city,
        location_raw: posting.location.slice(0, 500),
        remote: loc.remote,
        employment_type: req.output.employment_type !== "unknown" ? req.output.employment_type : employmentFrom(posting.employmentRaw, posting.title),
        seniority: req.output.seniority !== "unknown" ? req.output.seniority : seniorityFromTitle(posting.title),
        years_min: req.output.years_min,
        years_max: req.output.years_max,
        description: posting.description.slice(0, 20_000),
        apply_url: posting.applyUrl,
        ats_type: posting.atsType,
        ats_board_token: posting.atsToken,
        apply_priority: posting.priority,
        posted_at: posting.postedAt,
        req: req.output as unknown as Json,
        skills,
        eligibility: el.batches.length || el.branches.length || el.degrees.length || el.min_cgpa ? (el as unknown as Json) : null,
        is_active: true,
        sources: ["user"],
      },
      { onConflict: "dedupe_key" },
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(`save external job: ${error?.message}`);
  return data.id;
}
