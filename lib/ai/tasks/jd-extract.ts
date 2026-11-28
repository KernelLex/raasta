import { z } from "zod";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";
import type { AIRequest } from "../types";

/**
 * jd_extract (BUILD.md §9.3 step 4, §8.1): structured requirements from a job description.
 * Haiku via the Message Batches API (50% off) for crawled jobs; sync for user-added jobs (Phase 5).
 */
export const jdExtractSchema = z.object({
  must_have_skills: z.array(z.string()).max(15),
  nice_to_have_skills: z.array(z.string()).max(15),
  years_min: z.number().nullable(),
  years_max: z.number().nullable(),
  seniority: z.enum(["intern", "entry", "mid", "senior", "lead", "unknown"]),
  employment_type: z.enum(["full_time", "intern", "contract", "part_time", "unknown"]),
  responsibilities: z.array(z.string()).max(6),
  keywords: z.array(z.string()).max(15),
  education_req: z.string(),
  work_auth_notes: z.string(),
  salary_in_text: z.string(),
  eligibility: z.object({
    batches: z.array(z.number().int()).max(6),
    branches: z.array(z.string()).max(8),
    degrees: z.array(z.string()).max(8),
    min_cgpa: z.number().nullable(),
  }),
});
export type JdExtract = z.infer<typeof jdExtractSchema>;

export const JD_EXTRACT_SYSTEM = `You extract hiring requirements from one job posting into the schema.
- must_have_skills: specific skills/tools/languages the posting REQUIRES. nice_to_have_skills: ones it calls preferred/bonus/plus.
  Use standard names ("JavaScript", "PostgreSQL", "AWS"). No soft skills, no vague areas.
- years_min / years_max: only if stated (e.g. "2-4 years" → 2 and 4; "3+ years" → 3 and null). Otherwise null.
- seniority and employment_type: from the posting; "unknown" if it doesn't say.
- responsibilities: up to 6 short phrases. keywords: up to 15 ATS keywords the posting repeats.
- education_req, work_auth_notes (visa/sponsorship/citizenship), salary_in_text: copy briefly if present, else "".
- eligibility (fresher drives): graduation batches (e.g. 2025, 2026), branches, degrees, minimum CGPA out of 10 — only if stated.
Never invent anything that isn't in the posting.
${UNTRUSTED_NOTE}`;

export function jdExtractRequest(job: { title: string; company: string; description: string | null }): AIRequest {
  return {
    system: JD_EXTRACT_SYSTEM,
    cacheSystem: true,
    messages: [
      {
        role: "user",
        content: `Job title: ${job.title}\nCompany: ${job.company}\n\n${wrapUntrusted((job.description ?? "").slice(0, 8000), "job_posting")}`,
      },
    ],
  };
}
