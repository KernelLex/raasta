import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EVENTS, inngest } from "@/inngest/client";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { checkQuota } from "@/lib/quota";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createTask } from "@/lib/tasks";
import { isDraftEmpty } from "@/lib/vault/draft";
import { loadConfirmedVault } from "@/lib/vault/store";
import type { TemplateName } from "./schema";

export type StartTailorInput = { jobId: string; template: TemplateName; pinned?: string[]; excluded?: string[] };
export type StartTailorOutcome = { ok: true; versionId: string; taskId: string } | { ok: false; error: string };

/**
 * Starts the tailor pipeline for one job (BUILD.md §10.3). Shared by the web app (RLS client) and the
 * extension API (secret-key client), so every query is scoped to userId explicitly.
 */
export async function startTailorFor(db: SupabaseClient<Database>, userId: string, input: StartTailorInput): Promise<StartTailorOutcome> {
  const vault = await loadConfirmedVault(db, userId);
  if (isDraftEmpty(vault) || vault.experiences.length + vault.projects.length === 0) {
    return { ok: false, error: "Add some experience or projects to your vault first." };
  }
  try {
    await checkQuota(userId, "tailor_resume", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const { data: job } = await db
    .from("jobs")
    .select("id, title, company, country, req, skills")
    .eq("id", input.jobId)
    .or(`added_by.is.null,added_by.eq.${userId}`)
    .maybeSingle();
  if (!job) return { ok: false, error: "That job isn't available any more." };

  const { data: version, error } = await db
    .from("resume_versions")
    .insert({
      user_id: userId,
      job_id: job.id,
      kind: "tailored",
      title: `${job.title} · ${job.company}`,
      template: input.template,
      doc: {},
      provenance: {},
      status: "generating",
      job_snapshot: { title: job.title, company: job.company, country: job.country, req: job.req, skills: job.skills, pinned: input.pinned ?? [], excluded: input.excluded ?? [] } as unknown as Json,
    })
    .select("id")
    .single();
  if (error || !version) return { ok: false, error: "We couldn't start. Please try again." };

  const taskId = await createTask(userId, "tailor_resume", "Starting…");
  await db.from("resume_versions").update({ task_id: taskId }).eq("id", version.id).eq("user_id", userId);
  await inngest.send({ name: EVENTS.tailorRequested, data: { versionId: version.id, userId, taskId } });
  return { ok: true, versionId: version.id, taskId };
}
