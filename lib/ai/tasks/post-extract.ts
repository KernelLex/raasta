import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import type { AIRequest } from "../types";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * post_extract (BUILD.md §9A.4 step 3): one public job post → the jobs it lists. Runs on Groq's free plan only
 * (D-024), so the prompt is kept short. Links are given as L1…Ln and the model answers with numbers, so it can
 * only point at links that are really in the post.
 */
export const MAX_POST_CHARS = 2_500;
export const MAX_POST_LINKS = 12;

export const postExtractSchema = z.object({
  is_job_post: z.boolean(),
  /** "comment LINK", "DM for link", "link in bio": the post hides its apply link. */
  link_hidden: z.boolean(),
  jobs: z
    .array(
      z.object({
        company: z.string(),
        role: z.string(),
        locations: z.array(z.string()).max(6),
        work_mode: z.enum(["onsite", "hybrid", "remote", "unknown"]),
        employment_type: z.enum(["full_time", "intern", "contract", "part_time", "unknown"]),
        batches: z.array(z.number().int()).max(8),
        degrees: z.array(z.string()).max(8),
        branches: z.array(z.string()).max(8),
        min_cgpa: z.number().nullable(),
        experience_min_years: z.number().nullable(),
        experience_max_years: z.number().nullable(),
        pay_text: z.string(),
        pay_min: z.number().nullable(),
        pay_max: z.number().nullable(),
        pay_currency: z.string().nullable(),
        pay_period: z.enum(["year", "month", "hour", "unknown"]),
        deadline: z.string().nullable(),
        skills: z.array(z.string()).max(15),
        link_refs: z.array(z.number().int()).max(5),
        summary: z.string(),
      }),
    )
    .max(12),
});
export type PostExtract = z.infer<typeof postExtractSchema>;
export type PostJob = PostExtract["jobs"][number];

export const POST_EXTRACT_SYSTEM = `You read one public job post (Telegram channel, job blog or forum) and list the jobs it advertises.
- is_job_post: false for courses, webinars, ads, news or anything that isn't hiring. Then jobs = [].
- One entry per distinct role (a post may list several companies or roles). Copy the company name as written;
  role is the job title only ("System Engineer"), without drive names, batches or hashtags.
- locations: cities/countries named for that role. work_mode and employment_type from the post, else "unknown".
- batches: graduation years allowed (e.g. 2025, 2026). degrees/branches only if stated. min_cgpa out of 10 if stated.
- experience_min_years / max: only if stated ("0-2 years" → 0 and 2; "fresher" → 0 and 0).
- pay: pay_text as written; pay_min/pay_max as plain numbers in pay_currency (ISO, e.g. INR) per pay_period
  ("6-8 LPA" → 600000, 800000, INR, year; "₹25,000/month stipend" → 25000, 25000, INR, month). Unknown → null, "unknown".
- deadline: last date to apply as YYYY-MM-DD if stated, else null.
- skills: tools/languages the post asks for. summary: one or two plain sentences about the role, no contact details.
- link_refs: numbers of the links (L1, L2 …) that apply to or describe THIS role. Never invent links.
- link_hidden: true if the post says to comment, DM or check a bio to get the link.
Never invent facts that aren't in the post.
${UNTRUSTED_NOTE}`;

export type PostForExtraction = { text: string; links: string[]; postedAt: string | null; sourceLabel: string };

export function postExtractRequest(post: PostForExtraction): AIRequest {
  const links = post.links.slice(0, MAX_POST_LINKS);
  const linkList = links.length ? links.map((l, i) => `L${i + 1}: ${l}`).join("\n") : "(none)";
  return {
    system: POST_EXTRACT_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Post from ${post.sourceLabel}${post.postedAt ? `, posted ${post.postedAt.slice(0, 10)}` : ""}:\n${wrapUntrusted(post.text.slice(0, MAX_POST_CHARS), "job_post")}\n\nLinks in the post:\n${linkList}`,
      },
    ],
  };
}

/** Link numbers → the post's own URLs. Out-of-range numbers are dropped (the model can't add a link). */
export function linksForJob(job: Pick<PostJob, "link_refs">, links: string[]): string[] {
  const usable = links.slice(0, MAX_POST_LINKS);
  return [...new Set(job.link_refs.filter((n) => n >= 1 && n <= usable.length).map((n) => usable[n - 1]))];
}

export function runPostExtract(post: PostForExtraction, deps: RunDeps) {
  return runAI({ task: "post_extract", userId: null, schema: postExtractSchema, request: postExtractRequest(post) }, deps);
}
