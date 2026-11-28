import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { QuotaExceededError } from "@/lib/ai/errors";
import type { RunDeps } from "@/lib/ai/run";
import { INTEL_SECTIONS, runCompanyIntel, type IntelFact } from "@/lib/ai/tasks/company-intel";
import { runInterviewFeedback, type Feedback } from "@/lib/ai/tasks/interview-feedback";
import { runInterviewPrep, type InterviewPrep } from "@/lib/ai/tasks/interview-prep";
import { companyKey } from "@/lib/jobs/text";
import type { Database, Json } from "@/lib/supabase/database.types";
import { loadConfirmedVault } from "@/lib/vault/store";

/**
 * Company intel (shared cache) and interview prep (per user + job), BUILD.md §14/E3.
 * Every query on user data is scoped to userId.
 */
type Db = SupabaseClient<Database>;
export const INTEL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class PrepError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = "PrepError";
  }
}

const factSchema = z.object({ section: z.enum(INTEL_SECTIONS), text: z.string(), date: z.string(), urls: z.array(z.string()).min(1) });
export const briefSchema = z.object({ company: z.string(), facts: z.array(factSchema) });
export type Intel = { key: string; company: string; facts: IntelFact[]; citations: { url: string; title: string }[]; fetchedAt: string };

export async function cachedIntel(db: Db, company: string): Promise<Intel | null> {
  const key = companyKey(company);
  const { data } = await db.from("company_intel").select("brief, citations, fetched_at").eq("company_key", key).maybeSingle();
  const brief = briefSchema.safeParse(data?.brief);
  if (!data?.fetched_at || !brief.success) return null;
  return { key, company: brief.data.company, facts: brief.data.facts, citations: (data.citations as Intel["citations"]) ?? [], fetchedAt: data.fetched_at };
}

/** Fresh cached intel, or research it once for everyone (BUILD.md: cached 7 days per company, shared). */
export async function ensureIntel(admin: Db, job: { company: string; company_domain: string | null; title: string; country: string | null }, userId: string | null, run: RunDeps, now = Date.now()): Promise<{ intel: Intel; cached: boolean }> {
  const hit = await cachedIntel(admin, job.company);
  if (hit && now - Date.parse(hit.fetchedAt) < INTEL_TTL_MS) return { intel: hit, cached: true };
  const res = await runCompanyIntel({ company: job.company, domain: job.company_domain, title: job.title, country: job.country ?? "IN" }, userId, run);
  const key = companyKey(job.company);
  const fetchedAt = new Date(now).toISOString();
  await admin.from("company_intel").upsert({ company_key: key, brief: { company: job.company, facts: res.facts } as unknown as Json, citations: res.citations as unknown as Json, fetched_at: fetchedAt, cost_usd: res.costUsd });
  return { intel: { key, company: job.company, facts: res.facts, citations: res.citations, fetchedAt }, cached: false };
}

async function visibleJob(db: Db, userId: string, jobId: string) {
  const { data } = await db.from("jobs").select("id, title, company, company_domain, country, description, req").eq("id", jobId).or(`added_by.is.null,added_by.eq.${userId}`).maybeSingle();
  if (!data) throw new PrepError("That job isn't available any more.");
  return data;
}

export const prepDocSchema = z.object({ version: z.literal(1), prep: z.custom<InterviewPrep>(), intelKey: z.string().nullable() });

/** Interview prep for one job: intel (cached or researched; skipped if the intel budget is used up) + prep. */
export async function generatePrep(admin: Db, userId: string, jobId: string, run: RunDeps): Promise<string> {
  const job = await visibleJob(admin, userId, jobId);
  const vault = await loadConfirmedVault(admin, userId);
  if (vault.experiences.length + vault.projects.length === 0) throw new PrepError("Add some experience or projects to your vault first.");
  let intel: Intel | null = null;
  try {
    intel = (await ensureIntel(admin, job, userId, run)).intel;
  } catch (err) {
    if (!(err instanceof QuotaExceededError)) throw err;
    intel = await cachedIntel(admin, job.company); // a stale brief is better than none
  }
  const { prep } = await runInterviewPrep({ vault, job, intel: intel?.facts ?? [] }, userId, run);
  const content = { version: 1, prep, intelKey: intel?.key ?? null };
  const { data: prev } = await admin.from("generated_docs").select("id").eq("user_id", userId).eq("job_id", jobId).eq("type", "interview_prep").limit(1).maybeSingle();
  const res = prev
    ? await admin.from("generated_docs").update({ content: content as unknown as Json }).eq("id", prev.id).eq("user_id", userId).select("id").single()
    : await admin.from("generated_docs").insert({ user_id: userId, job_id: jobId, type: "interview_prep", content: content as unknown as Json }).select("id").single();
  if (res.error || !res.data) throw new Error(`save prep: ${res.error?.message}`);
  return res.data.id;
}

export type PracticeDoc = { version: 1; question: string; answer: string; feedback: Feedback };

/** Practice mode: feedback on a typed answer, saved with the job (user's RLS client). */
export async function practice(db: Db, userId: string, jobId: string, question: string, answer: string, run: RunDeps): Promise<{ id: string; doc: PracticeDoc }> {
  const job = await visibleJob(db, userId, jobId);
  const vault = await loadConfirmedVault(db, userId);
  const { feedback } = await runInterviewFeedback({ vault, question, answer, job }, userId, run);
  const doc: PracticeDoc = { version: 1, question, answer, feedback };
  const { data, error } = await db.from("generated_docs").insert({ user_id: userId, job_id: jobId, type: "interview_practice", content: doc as unknown as Json }).select("id").single();
  if (error || !data) throw new Error(`save practice: ${error?.message}`);
  return { id: data.id, doc };
}
