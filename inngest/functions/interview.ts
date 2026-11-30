import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { ensureIntel, generatePrep, PrepError } from "@/lib/interview/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

/** Company intel (shared cache) or full interview prep for one job (BUILD.md §14/E3). Steps return ids/flags only. */
export const prepareInterview = inngest.createFunction(
  {
    id: "prepare-interview",
    triggers: [{ event: EVENTS.interviewRequested }],
    retries: 1,
    // One run per company at a time: prep needs the company research too, so a "Research" click followed by
    // "Prepare" (or two users on the same company) would otherwise pay for the same research twice. The second
    // run waits, then finds it in the shared cache. startInterviewTask always sends companyKey (the job id if empty).
    concurrency: { key: "event.data.companyKey", limit: 1 },
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Please try again." });
    },
  },
  async ({ event, step }) => {
    const q = z.object({ userId: z.uuid(), jobId: z.uuid(), taskId: z.uuid(), kind: z.enum(["intel", "prep"]) }).parse(event.data);
    return step.run(q.kind, async () => {
      const admin = createAdminClient();
      try {
        if (q.kind === "intel") {
          await updateTask(q.taskId, { status: "running", progress: 30, message: "Researching the company…" });
          const { data: job } = await admin.from("jobs").select("title, company, company_domain, country").eq("id", q.jobId).or(`added_by.is.null,added_by.eq.${q.userId}`).maybeSingle();
          if (!job) throw new PrepError("That job isn't available any more.");
          const { cached } = await ensureIntel(admin, job, q.userId, defaultRunDeps());
          await updateTask(q.taskId, { status: "done", progress: 100, message: "Done" });
          return { ok: true, cached };
        }
        await updateTask(q.taskId, { status: "running", progress: 25, message: "Reading about the company and the role…" });
        const id = await generatePrep(admin, q.userId, q.jobId, defaultRunDeps());
        await updateTask(q.taskId, { status: "done", progress: 100, message: "Done", result: { id } });
        return { ok: true, id };
      } catch (err) {
        if (err instanceof QuotaExceededError || err instanceof PrepError) {
          await updateTask(q.taskId, { status: "failed", message: err.userMessage });
          return { ok: false };
        }
        throw err;
      }
    });
  },
);
