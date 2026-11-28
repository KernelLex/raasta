import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { TONES } from "@/lib/letters/core";
import { generateLetters, LetterError } from "@/lib/letters/store";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

/** Cover letter, or cold email + LinkedIn note, for one job (BUILD.md §14/E1). Steps return ids only. */
export const writeLetters = inngest.createFunction(
  {
    id: "write-letters",
    triggers: [{ event: EVENTS.lettersRequested }],
    retries: 1,
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Please try again." });
    },
  },
  async ({ event, step }) => {
    const input = z
      .object({ userId: z.uuid(), jobId: z.uuid(), taskId: z.uuid(), kind: z.enum(["cover_letter", "outreach"]), tone: z.enum(TONES), noteLimit: z.number().int().optional() })
      .parse(event.data);
    return step.run("write", async () => {
      await updateTask(input.taskId, { status: "running", progress: 30, message: input.kind === "cover_letter" ? "Writing your cover letter…" : "Writing your messages…" });
      try {
        const ids = await generateLetters(createAdminClient(), input, defaultRunDeps());
        await updateTask(input.taskId, { status: "done", progress: 100, message: "Done", result: { ids } });
        return { ids };
      } catch (err) {
        if (err instanceof QuotaExceededError || err instanceof LetterError) {
          await updateTask(input.taskId, { status: "failed", message: err.userMessage });
          return { ids: [] };
        }
        throw err;
      }
    });
  },
);
