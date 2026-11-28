import { NonRetriableError } from "inngest";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { runAI } from "@/lib/ai/run";
import { jdExtractRequest, jdExtractSchema } from "@/lib/ai/tasks/jd-extract";
import { runTailorPipeline } from "@/lib/resume/tailor";
import { TEMPLATES, type TemplateName } from "@/lib/resume/schema";
import type { JobSnapshot } from "@/lib/resume/versions";
import type { ParseabilityFlags } from "@/lib/scoring/resume-score";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { updateTask } from "@/lib/tasks";
import { loadConfirmedVault } from "@/lib/vault/store";
import { EVENTS, inngest } from "../client";

/**
 * Tailor pipeline (BUILD.md §10.3) with live progress. The whole run is one step so resume content is never
 * returned into Inngest's stored step state; it's written straight to resume_versions.
 */
async function fail(versionId: string, taskId: string, message: string) {
  await createAdminClient().from("resume_versions").update({ status: "failed" }).eq("id", versionId);
  await updateTask(taskId, { status: "failed", message });
}

export const tailorResume = inngest.createFunction(
  {
    id: "tailor-resume",
    triggers: [{ event: EVENTS.tailorRequested }],
    retries: 1,
    concurrency: { limit: 3 },
    onFailure: async ({ event }) => {
      const d = event.data.event.data as { versionId?: string; taskId?: string };
      if (d.versionId && d.taskId) await fail(d.versionId, d.taskId, "Something went wrong while making your resume. Please try again.");
    },
  },
  async ({ event, step }) => {
    const { versionId, userId, taskId } = z.object({ versionId: z.uuid(), userId: z.uuid(), taskId: z.uuid() }).parse(event.data);

    const outcome = await step.run("tailor", async () => {
      const admin = createAdminClient();
      const { data: v } = await admin.from("resume_versions").select("user_id, job_id, template, job_snapshot").eq("id", versionId).single();
      if (!v || v.user_id !== userId) throw new NonRetriableError("version not found");
      await updateTask(taskId, { status: "running", progress: 5, message: "Reading the job…" });

      const snapshot = (v.job_snapshot ?? {}) as JobSnapshot;
      const deps = defaultRunDeps();
      try {
        // Requirements: use the extracted ones, or extract now (Haiku, ~0.05¢).
        let req = snapshot.req;
        if (!req && v.job_id) {
          const { data: job } = await admin.from("jobs").select("title, company, description, req").eq("id", v.job_id).single();
          if (job?.req) req = job.req as Record<string, unknown>;
          else if (job) {
            const res = await runAI({ task: "jd_extract", userId, schema: jdExtractSchema, request: jdExtractRequest(job) }, deps);
            req = res.output as unknown as Record<string, unknown>;
            await admin.from("jobs").update({ req: res.output as unknown as Json }).eq("id", v.job_id);
          }
        }

        const vault = await loadConfirmedVault(admin, userId);
        const { data: upload } = await admin.from("uploads").select("parseability").eq("user_id", userId).eq("parse_status", "done").order("created_at", { ascending: false }).limit(1).maybeSingle();
        const template = ((TEMPLATES as readonly string[]).includes(v.template) ? v.template : "classic") as TemplateName;

        const r = await runTailorPipeline(
          {
            userId,
            vault,
            job: { title: snapshot.title, company: snapshot.company, country: snapshot.country, req, skills: snapshot.skills },
            template,
            pinned: snapshot.pinned,
            excluded: snapshot.excluded,
            masterParseability: (upload?.parseability as ParseabilityFlags | null) ?? null,
          },
          { run: deps, progress: (pct, msg) => updateTask(taskId, { progress: pct, message: msg }) },
        );

        const pdfPath = `${userId}/${versionId}.pdf`;
        const docxPath = `${userId}/${versionId}.docx`;
        await admin.storage.from("resumes").upload(pdfPath, r.pdf, { contentType: "application/pdf", upsert: true });
        await admin.storage.from("resumes").upload(docxPath, r.docx, { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", upsert: true });

        const { error } = await admin
          .from("resume_versions")
          .update({
            status: "ready",
            doc: r.doc as unknown as Json,
            provenance: r.provenance as unknown as Json,
            ats_score: r.atsAfter.total,
            score_before: r.atsBefore.total,
            score_breakdown: { before: r.atsBefore.parts, after: r.atsAfter.parts } as unknown as Json,
            keyword_coverage: r.atsAfter.coverage as unknown as Json,
            critique: r.critique as unknown as Json,
            page_count: r.pages,
            pdf_path: pdfPath,
            docx_path: docxPath,
            job_snapshot: {
              ...snapshot,
              req,
              missing_requirements: r.missingRequirements,
              removed: r.removed,
              suggestion: r.suggestion,
              fixes_applied: r.fixesApplied,
              self_test_problems: r.selfTest.problems,
            } as unknown as Json,
          })
          .eq("id", versionId);
        if (error) throw new Error(`save version: ${error.message}`);
        return { ok: true as const };
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          await fail(versionId, taskId, err.userMessage);
          return { ok: false as const };
        }
        throw err;
      }
    });

    if (outcome.ok) await step.run("done", () => updateTask(taskId, { status: "done", progress: 100, message: "Done", result: { versionId } }));
    return outcome;
  },
);
