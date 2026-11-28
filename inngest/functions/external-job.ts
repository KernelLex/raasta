import { NonRetriableError } from "inngest";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { AIOutputError, AIRefusalError, QuotaExceededError } from "@/lib/ai/errors";
import { addExternalJob, ExternalJobError } from "@/lib/jobs/external";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

/** "Add a job" (BUILD.md §9.6): link or pasted text → private, tailorable job. Returns only the job id. */
export const addExternalJobFn = inngest.createFunction(
  {
    id: "add-external-job",
    triggers: [{ event: EVENTS.externalJobRequested }],
    retries: 1,
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Try again, or paste the job text instead." });
    },
  },
  async ({ event, step }) => {
    const d = z.object({ userId: z.uuid(), taskId: z.uuid(), url: z.string().max(2000).optional(), text: z.string().max(30_000).optional() }).parse(event.data);
    const result = await step.run("add", async () => {
      await updateTask(d.taskId, { status: "running", progress: 10, message: "Starting…" });
      try {
        const jobId = await addExternalJob(createAdminClient(), { userId: d.userId, url: d.url, text: d.text }, { run: defaultRunDeps(), progress: (pct, msg) => updateTask(d.taskId, { progress: pct, message: msg }) });
        return { jobId };
      } catch (err) {
        const message =
          err instanceof ExternalJobError || err instanceof QuotaExceededError
            ? err.userMessage
            : err instanceof AIOutputError || err instanceof AIRefusalError
              ? "We couldn't read that job. Paste the job text instead."
              : null;
        if (message) {
          await updateTask(d.taskId, { status: "failed", message });
          return { jobId: null };
        }
        throw err;
      }
    });
    if (!result.jobId) throw new NonRetriableError("not added");
    await step.sendEvent("match", { name: EVENTS.jobsMatchUser, data: { userId: d.userId } });
    await step.run("done", () => updateTask(d.taskId, { status: "done", progress: 100, message: "Done", result: { jobId: result.jobId } }));
    return result;
  },
);
