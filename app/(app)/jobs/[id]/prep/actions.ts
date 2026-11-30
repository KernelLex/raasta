"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { requireUser } from "@/lib/auth/roles";
import { cachedIntel, INTEL_TTL_MS, practice, PrepError, type PracticeDoc } from "@/lib/interview/store";
import { companyKey } from "@/lib/jobs/text";
import { checkQuota } from "@/lib/quota";
import { createClient } from "@/lib/supabase/server";
import { createTask } from "@/lib/tasks";

export type StartResult = { ok: true; task: { id: string; status: string; progress: number; message: string } } | { ok: false; error: string };

/** Company intel or interview prep (BUILD.md §14/E3). Intel quota only counts when the shared cache is stale. */
export async function startInterviewTask(jobIdRaw: string, kind: "intel" | "prep"): Promise<StartResult> {
  const user = await requireUser();
  const jobId = z.uuid().parse(jobIdRaw);
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("company").eq("id", jobId).maybeSingle();
  if (!job) return { ok: false, error: "That job isn't available any more." };
  try {
    const intel = await cachedIntel(supabase, job.company);
    const fresh = intel && Date.now() - Date.parse(intel.fetchedAt) < INTEL_TTL_MS;
    if (!fresh) await checkQuota(user.id, "company_intel", dbQuotaDeps());
    if (kind === "prep") await checkQuota(user.id, "interview_prep", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const taskId = await createTask(user.id, `interview_${kind}`, "Starting…");
  // companyKey serialises research and prep per company (see prepareInterview's concurrency key).
  await inngest.send({ name: EVENTS.interviewRequested, data: { userId: user.id, jobId, taskId, kind, companyKey: companyKey(job.company) || jobId } });
  return { ok: true, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}

const practiceSchema = z.object({ jobId: z.uuid(), question: z.string().trim().min(5).max(500), answer: z.string().trim().min(20, "Write a few sentences first.").max(4000) });

export async function practiceAction(input: z.input<typeof practiceSchema>): Promise<{ ok: true; id: string; doc: PracticeDoc } | { ok: false; error: string }> {
  const user = await requireUser();
  const parsed = practiceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Write a few sentences first." };
  try {
    const res = await practice(await createClient(), user.id, parsed.data.jobId, parsed.data.question, parsed.data.answer, defaultRunDeps());
    revalidatePath(`/jobs/${parsed.data.jobId}/prep`);
    return { ok: true, ...res };
  } catch (err) {
    if (err instanceof QuotaExceededError || err instanceof PrepError) return { ok: false, error: err.userMessage };
    return { ok: false, error: "We couldn't get feedback right now. Please try again." };
  }
}
