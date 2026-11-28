"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { runRecruiterCritique } from "@/lib/ai/tasks/recruiter-critique";
import { requireUser } from "@/lib/auth/roles";
import { checkQuota } from "@/lib/quota";
import { resumeToText } from "@/lib/resume/master";
import { TEMPLATES, type Provenance } from "@/lib/resume/schema";
import { loadVersion, saveEditedDoc } from "@/lib/resume/versions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createTask } from "@/lib/tasks";
import { isDraftEmpty } from "@/lib/vault/draft";
import { loadVaultDraft } from "@/lib/vault/store";

const startSchema = z.object({
  jobId: z.uuid(),
  template: z.enum(TEMPLATES),
  pinned: z.array(z.uuid()).max(40).default([]),
  excluded: z.array(z.uuid()).max(40).default([]),
});

export type StartTailorResult = { ok: true; versionId: string; task: { id: string; status: string; progress: number; message: string } } | { ok: false; error: string };

/** Starts the tailor pipeline for one job (BUILD.md §10.3). */
export async function startTailor(input: z.input<typeof startSchema>): Promise<StartTailorResult> {
  const user = await requireUser();
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something's off with that request." };
  const supabase = await createClient();

  const vault = await loadVaultDraft(supabase, user.id);
  if (isDraftEmpty(vault) || vault.experiences.length + vault.projects.length === 0) {
    return { ok: false, error: "Add some experience or projects to your vault first." };
  }
  try {
    await checkQuota(user.id, "tailor_resume", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const { data: job } = await supabase.from("jobs").select("id, title, company, country, req, skills").eq("id", parsed.data.jobId).maybeSingle();
  if (!job) return { ok: false, error: "That job isn't available any more." };

  const { data: version, error } = await supabase
    .from("resume_versions")
    .insert({
      user_id: user.id,
      job_id: job.id,
      kind: "tailored",
      title: `${job.title} · ${job.company}`,
      template: parsed.data.template,
      doc: {},
      provenance: {},
      status: "generating",
      job_snapshot: { title: job.title, company: job.company, country: job.country, req: job.req, skills: job.skills, pinned: parsed.data.pinned, excluded: parsed.data.excluded } as unknown as Json,
    })
    .select("id")
    .single();
  if (error || !version) return { ok: false, error: "We couldn't start. Please try again." };

  const taskId = await createTask(user.id, "tailor_resume", "Starting…");
  await supabase.from("resume_versions").update({ task_id: taskId }).eq("id", version.id);
  await inngest.send({ name: EVENTS.tailorRequested, data: { versionId: version.id, userId: user.id, taskId } });
  return { ok: true, versionId: version.id, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}

/** Editor autosave: re-check provenance (your edits count as approved), recompute the ATS score and pages. */
export async function saveVersionDoc(input: { versionId: string; doc: unknown; editedKeys: string[]; template?: string }) {
  await requireUser();
  const supabase = await createClient();
  const version = await loadVersion(supabase, z.uuid().parse(input.versionId));
  if (!version) return { ok: false as const, error: "Not found" };
  const template = input.template && (TEMPLATES as readonly string[]).includes(input.template) ? (input.template as (typeof TEMPLATES)[number]) : undefined;
  try {
    const r = await saveEditedDoc(supabase, version, input.doc, input.editedKeys, template);
    return { ok: true as const, provenance: r.provenance, ats: r.ats, pages: r.pages, removed: r.removed };
  } catch {
    return { ok: false as const, error: "We couldn't save that. Please try again." };
  }
}

/** "Approve" an unverified bullet: the user confirms it's true (BUILD.md §10.4). */
export async function approveBullet(versionId: string, key: string) {
  await requireUser();
  const supabase = await createClient();
  const version = await loadVersion(supabase, z.uuid().parse(versionId));
  if (!version || !version.provenance[key]) return { ok: false as const };
  const provenance: Provenance = { ...version.provenance, [key]: { ...version.provenance[key], status: "approved" } };
  await supabase.from("resume_versions").update({ provenance: provenance as unknown as Json }).eq("id", version.id);
  revalidatePath(`/tailor/${version.id}`);
  return { ok: true as const, provenance };
}

/** "Save as new version": a copy you can change without losing this one. */
export async function saveAsNewVersion(versionId: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const v = await loadVersion(supabase, z.uuid().parse(versionId));
  if (!v?.doc) return { ok: false as const };
  const { data } = await supabase
    .from("resume_versions")
    .insert({
      user_id: user.id,
      job_id: v.jobId,
      kind: "tailored",
      title: `${v.title} (copy)`,
      template: v.template,
      doc: v.doc as unknown as Json,
      provenance: v.provenance as unknown as Json,
      ats_score: v.atsScore,
      score_before: v.scoreBefore,
      score_breakdown: v.breakdown as Json,
      critique: v.critique as Json,
      keyword_coverage: v.keywordCoverage as unknown as Json,
      page_count: v.pageCount,
      job_snapshot: v.snapshot as unknown as Json,
      parent_id: v.id,
      status: "ready",
    })
    .select("id")
    .single();
  revalidatePath("/resumes");
  return data ? { ok: true as const, id: data.id } : { ok: false as const };
}

/** A fresh recruiter review of the current text (counts toward the critique limit). */
export async function rerunCritique(versionId: string) {
  const user = await requireUser();
  const supabase = await createClient();
  const v = await loadVersion(supabase, z.uuid().parse(versionId));
  if (!v?.doc || !v.snapshot) return { ok: false as const, error: "Not found" };
  try {
    const res = await runRecruiterCritique(
      { resumeText: resumeToText(v.doc, { includeContact: false }), title: v.snapshot.title, company: v.snapshot.company, country: v.snapshot.country ?? "India", req: v.snapshot.req },
      user.id,
      defaultRunDeps(),
    );
    await supabase.from("resume_versions").update({ critique: res.output as unknown as Json }).eq("id", v.id);
    revalidatePath(`/tailor/${v.id}`);
    return { ok: true as const, critique: res.output };
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false as const, error: err.userMessage };
    return { ok: false as const, error: "The review didn't work this time. Please try again." };
  }
}
