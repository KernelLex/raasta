import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * external_job_fetch / external_job_parse (BUILD.md §9.6): turn a careers-page URL (Claude web_fetch)
 * or pasted job text into job fields. LinkedIn/Indeed/Naukri/Glassdoor are never fetched (blocked domains).
 */
export const externalJobSchema = z.object({
  is_job_posting: z.boolean(),
  title: z.string(),
  company: z.string(),
  location: z.string(),
  employment_type: z.string(),
  description: z.string(),
  apply_url: z.string(),
});
export type ExternalJob = z.infer<typeof externalJobSchema>;

const RULES = `Extract ONE job posting into the schema.
- is_job_posting: false if the content isn't a single job posting (a listing page, login wall, error page, unrelated page).
- title, company, location exactly as written ("" if absent). employment_type only if stated ("" otherwise).
- description: the posting's full text (responsibilities, requirements, benefits), cleaned of navigation and cookie banners, up to about 8000 characters.
- apply_url: the application link if shown, else "".
Never invent anything. ${UNTRUSTED_NOTE}`;

export function runExternalJobFetch(url: string, userId: string, deps: RunDeps) {
  return runAI(
    {
      task: "external_job_fetch",
      userId,
      schema: externalJobSchema,
      request: { system: `You read job postings from the web with the web_fetch tool. ${RULES}`, messages: [{ role: "user", content: `Fetch this job posting and extract it: ${url}` }] },
    },
    deps,
  );
}

export function runExternalJobParse(text: string, userId: string, deps: RunDeps) {
  return runAI(
    {
      task: "external_job_parse",
      userId,
      schema: externalJobSchema,
      request: { system: `You read job postings that a job seeker pasted. ${RULES}`, messages: [{ role: "user", content: wrapUntrusted(text.slice(0, 20_000), "pasted_job") }] },
    },
    deps,
  );
}
