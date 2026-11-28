import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { salaryCheck } from "@/lib/salary/gather";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

/** Salary reality check (BUILD.md §14/E2): cached per (role, place, level); the user's ask is stored with their copy. */
export const salaryCheckFn = inngest.createFunction(
  {
    id: "salary-check",
    triggers: [{ event: EVENTS.salaryRequested }],
    retries: 1,
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Please try again." });
    },
  },
  async ({ event, step }) => {
    const q = z
      .object({ userId: z.uuid(), taskId: z.uuid(), role: z.string().min(2).max(80), country: z.string().length(2), city: z.string().max(80), seniority: z.string().max(20), ask: z.number().positive().nullable() })
      .parse(event.data);
    return step.run("check", async () => {
      await updateTask(q.taskId, { status: "running", progress: 30, message: "Looking for salary data…" });
      try {
        const admin = createAdminClient();
        const { result, cached } = await salaryCheck(admin, { role: q.role, country: q.country, city: q.city, seniority: q.seniority }, q.userId, defaultRunDeps());
        await admin.from("generated_docs").insert({ user_id: q.userId, type: "salary_check", content: { version: 1, ask: q.ask, result, cached } as unknown as Json });
        await updateTask(q.taskId, { status: "done", progress: 100, message: "Done" });
        return { ok: true, cached };
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          await updateTask(q.taskId, { status: "failed", message: err.userMessage });
          return { ok: false, cached: false };
        }
        throw err;
      }
    });
  },
);
