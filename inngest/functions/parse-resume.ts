import { NonRetriableError } from "inngest";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { AIOutputError, AIRefusalError, QuotaExceededError } from "@/lib/ai/errors";
import { kindFromMime, UnreadableFileError } from "@/lib/resume/extract";
import { draftFromParsed, parseResumeFile, unknownSkills } from "@/lib/resume/parse";
import { normalizeUnknownSkills } from "@/lib/skills/normalize";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { updateTask } from "@/lib/tasks";
import { EVENTS, inngest } from "../client";

const eventSchema = z.object({ uploadId: z.uuid(), taskId: z.uuid(), userId: z.uuid() });

const MESSAGES = {
  unreadable: "We couldn't read this file. Try another PDF or Word file, or fill in your vault by hand.",
  generic: "Something went wrong while reading your resume. Please try again.",
};

async function fail(taskId: string, uploadId: string, message: string) {
  await updateTask(taskId, { status: "failed", message });
  await createAdminClient().from("uploads").update({ parse_status: "failed" }).eq("id", uploadId);
}

/**
 * Upload → text → parse_resume → skill normalisation → uploads.parse_result (BUILD.md §17 Phase 1).
 * Privacy: steps return only ids/flags. Resume content stays in our DB and never goes into Inngest step state.
 */
export const parseResume = inngest.createFunction(
  {
    id: "parse-resume",
    triggers: [{ event: EVENTS.resumeParse }],
    retries: 2,
    onFailure: async ({ event }) => {
      const parsed = eventSchema.safeParse(event.data.event.data);
      if (parsed.success) await fail(parsed.data.taskId, parsed.data.uploadId, MESSAGES.generic);
    },
  },
  async ({ event, step }) => {
    const { uploadId, taskId, userId } = eventSchema.parse(event.data);

    await step.run("start", () => updateTask(taskId, { status: "running", progress: 10, message: "Reading your resume…" }));

    const outcome = await step.run("parse", async () => {
      const admin = createAdminClient();
      const { data: upload, error } = await admin
        .from("uploads")
        .select("user_id, storage_path, mime, file_name")
        .eq("id", uploadId)
        .single();
      if (error || !upload || upload.user_id !== userId) throw new NonRetriableError("upload not found");
      const kind = kindFromMime(upload.mime ?? "");
      if (!kind) {
        await fail(taskId, uploadId, MESSAGES.unreadable);
        return { ok: false };
      }

      await admin.from("uploads").update({ parse_status: "parsing" }).eq("id", uploadId);
      const file = await admin.storage.from("uploads").download(upload.storage_path);
      if (file.error || !file.data) throw new Error("download failed");
      const bytes = new Uint8Array(await file.data.arrayBuffer());

      try {
        await updateTask(taskId, { progress: 30, message: "Pulling out your experience and projects…" });
        const result = await parseResumeFile({ bytes, kind, fileName: upload.file_name ?? "resume", userId }, defaultRunDeps());

        await updateTask(taskId, { progress: 80, message: "Sorting out your skills…" });
        const skillMap = await normalizeUnknownSkills(unknownSkills(result.parsed), userId);
        const draft = draftFromParsed(result.parsed, skillMap);

        const { error: saveError } = await admin
          .from("uploads")
          .update({
            extracted_text: result.extracted.text,
            parse_status: "done",
            parse_result: { version: 1, draft } as unknown as Json,
            parseability: result.parseability as unknown as Json,
          })
          .eq("id", uploadId);
        if (saveError) throw new Error(`save parse result: ${saveError.message}`);
        return { ok: true };
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          await fail(taskId, uploadId, err.userMessage);
          return { ok: false };
        }
        if (err instanceof UnreadableFileError || err instanceof AIRefusalError) {
          await fail(taskId, uploadId, MESSAGES.unreadable);
          return { ok: false };
        }
        if (err instanceof AIOutputError) throw new NonRetriableError("parse output invalid");
        throw err;
      }
    });

    if (!outcome.ok) return { uploadId, ok: false };

    await step.run("done", () =>
      updateTask(taskId, { status: "done", progress: 100, message: "Done", result: { uploadId } }),
    );
    return { uploadId, ok: true };
  },
);
