import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

/**
 * Phase 0 demo pipeline: walks a task through a few steps so the Realtime progress bar
 * can be checked on /styleguide. Real pipelines (parse-resume, tailor-resume...) follow this shape.
 */
const STEPS = ["Getting things ready…", "Doing the work…", "Tidying up…"];

export const demoProgress = inngest.createFunction(
  { id: "demo-progress", triggers: [{ event: EVENTS.demoProgress }], retries: 2 },
  async ({ event, step }) => {
    const taskId = String((event.data as { taskId?: string }).taskId ?? "");
    if (!taskId) return { skipped: true };

    for (let i = 0; i < STEPS.length; i++) {
      await step.run(`step-${i + 1}`, () =>
        updateTask(taskId, { status: "running", progress: Math.round((i / STEPS.length) * 100), message: STEPS[i] }),
      );
      await step.sleep(`pause-${i + 1}`, "1s");
    }

    await step.run("finish", () => updateTask(taskId, { status: "done", progress: 100, message: "Done" }));
    return { taskId };
  },
);
