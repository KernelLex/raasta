"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { runApplicationAnswers, SensitiveQuestionError, type DraftedAnswer } from "@/lib/ai/tasks/application-answers";
import { classifyQuestion, OPEN_QUESTIONS, SENSITIVE_MESSAGE } from "@/lib/applications/questions";
import { logApplication, saveDefaults } from "@/lib/applications/store";
import { requireUser } from "@/lib/auth/roles";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { loadVaultDraft } from "@/lib/vault/store";

export async function saveDefaultsAction(input: unknown) {
  const user = await requireUser();
  try {
    const defaults = await saveDefaults(await createClient(), user.id, input);
    revalidatePath("/jobs", "layout");
    return { ok: true as const, defaults };
  } catch {
    return { ok: false as const, error: "We couldn't save that. Please try again." };
  }
}

export type AnswersResult = { ok: true; answers: DraftedAnswer[] } | { ok: false; error: string; sensitive?: boolean };

async function draft(jobId: string, questions: string[]): Promise<AnswersResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("title, company, description, req").eq("id", z.uuid().parse(jobId)).maybeSingle();
  if (!job) return { ok: false, error: "That job isn't available." };
  const vault = await loadVaultDraft(supabase, user.id);
  try {
    const { answers } = await runApplicationAnswers({ vault, job, questions }, user.id, defaultRunDeps());
    const { data: prev } = await supabase.from("generated_docs").select("id, content").eq("user_id", user.id).eq("job_id", jobId).eq("type", "application_answers").order("created_at", { ascending: false }).limit(1).maybeSingle();
    const merged = [...((prev?.content as { answers?: DraftedAnswer[] } | null)?.answers ?? []).filter((a) => !questions.includes(a.question)), ...answers];
    if (prev) await supabase.from("generated_docs").update({ content: { answers: merged } as unknown as Json }).eq("id", prev.id);
    else await supabase.from("generated_docs").insert({ user_id: user.id, job_id: jobId, type: "application_answers", content: { answers: merged } as unknown as Json });
    return { ok: true, answers: merged };
  } catch (err) {
    if (err instanceof SensitiveQuestionError) return { ok: false, error: SENSITIVE_MESSAGE, sensitive: true };
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    return { ok: false, error: "We couldn't write answers right now. Please try again." };
  }
}

/** Drafts answers to the common open questions for this job. */
export async function generateAnswers(jobId: string, company: string, title: string) {
  return draft(jobId, OPEN_QUESTIONS(company, title));
}

/** One more question from the form. Sensitive and standard questions never go to AI. */
export async function askQuestion(jobId: string, question: string): Promise<AnswersResult & { standardKey?: string }> {
  const q = question.trim().slice(0, 500);
  if (q.length < 5) return { ok: false, error: "Type the question as it appears on the form." };
  const kind = classifyQuestion(q);
  if (kind.kind === "sensitive") return { ok: false, error: SENSITIVE_MESSAGE, sensitive: true };
  if (kind.kind === "standard") return { ok: false, error: "This one uses your standard answers above, so it's always in your own words.", standardKey: kind.key };
  return draft(jobId, [q]);
}

const logSchema = z.object({ jobId: z.uuid(), versionId: z.uuid().nullable(), applied: z.boolean() });

/** "Did you apply?" → tracker row linked to the exact resume version (BUILD.md §12.1). */
export async function logApplicationAction(input: z.input<typeof logSchema>) {
  const user = await requireUser();
  const { jobId, versionId, applied } = logSchema.parse(input);
  const id = await logApplication(await createClient(), user.id, { jobId, versionId, status: applied ? "applied" : "preparing", via: "web" });
  revalidatePath("/applications");
  revalidatePath(`/jobs/${jobId}`);
  return { ok: true as const, id };
}
