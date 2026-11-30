"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { requireUser } from "@/lib/auth/roles";
import { checkQuota } from "@/lib/quota";
import { kindFromMime, MAX_UPLOAD_BYTES } from "@/lib/resume/constants";
import { createClient } from "@/lib/supabase/server";
import { createTask } from "@/lib/tasks";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { saveVaultDraft } from "@/lib/vault/store";
import { startRematch } from "@/lib/jobs/match-task";

export type SaveVaultResult =
  | { ok: true; percent: number; missing: number }
  | { ok: false; error: string; issues?: { path: string; message: string }[] };

/** Saves the whole vault (BUILD.md Phase 1). Used by the vault editor and the import review screen. */
export async function saveVaultAction(input: { draft: unknown; mode: "vault" | "review" }): Promise<SaveVaultResult> {
  const user = await requireUser();
  const check = vaultDraftSchema.safeParse(input.draft);
  if (!check.success) {
    return {
      ok: false,
      error: "A few fields need attention.",
      issues: check.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }

  const supabase = await createClient();
  let report: Awaited<ReturnType<typeof saveVaultDraft>>["report"];
  try {
    ({ report } = await saveVaultDraft(supabase, check.data));
    if (input.mode === "review") {
      await supabase.from("profiles").update({ onboarding_step: "preferences" }).eq("id", user.id);
    }
  } catch {
    return { ok: false, error: "We couldn't save your vault. Please try again." };
  }
  // The vault is saved; background work starting late never turns that into an error.
  // Skills changed → writing review (debounced) and fresh matches (the pages show progress until they're in).
  await startRematch(user.id, [{ name: EVENTS.vaultSaved, data: { userId: user.id } }]);
  revalidatePath("/vault");
  revalidatePath("/dashboard");
  return { ok: true, percent: report.percent, missing: report.items.length };
}

const startSchema = z.object({
  path: z.string().min(1).max(300),
  fileName: z.string().trim().min(1).max(200),
  mime: z.string(),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

export type StartParseResult =
  | { ok: true; uploadId: string; task: { id: string; status: string; progress: number; message: string } }
  | { ok: false; error: string };

/** After the browser uploads the file to Storage: record it and start the parse pipeline. */
export async function startResumeParse(input: z.input<typeof startSchema>): Promise<StartParseResult> {
  const user = await requireUser();
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That file is too big or not supported. Use a PDF or Word file under 5 MB." };
  const { path, fileName, mime, size } = parsed.data;
  if (!path.startsWith(`${user.id}/`) || !kindFromMime(mime)) {
    return { ok: false, error: "Use a PDF or Word (.docx) file." };
  }

  try {
    await checkQuota(user.id, "parse_resume", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }

  const supabase = await createClient();
  const { data: upload, error } = await supabase
    .from("uploads")
    .insert({ user_id: user.id, storage_path: path, file_name: fileName, mime, parse_status: "pending" })
    .select("id")
    .single();
  if (error || !upload) return { ok: false, error: "We couldn't start reading your file. Please try again." };

  const taskId = await createTask(user.id, "parse_resume", "Uploaded. Starting…");
  await inngest.send({ name: EVENTS.resumeParse, data: { uploadId: upload.id, taskId, userId: user.id, size } });
  await supabase.from("profiles").update({ onboarding_step: "review" }).eq("id", user.id);

  return { ok: true, uploadId: upload.id, task: { id: taskId, status: "queued", progress: 0, message: "Uploaded. Starting…" } };
}
