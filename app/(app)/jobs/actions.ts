"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { QuotaExceededError } from "@/lib/ai";
import { matchExplainSchema, runMatchExplain, type MatchExplain } from "@/lib/ai/tasks/job-match-explain";
import { defaultRunDeps } from "@/lib/ai";
import { requireUser } from "@/lib/auth/roles";
import type { MatchBreakdown } from "@/lib/jobs/match";
import { loadPreferences } from "@/lib/preferences/store";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { loadConfirmedVault } from "@/lib/vault/store";
import { vaultSkills } from "@/lib/vault/skills";

const stateSchema = z.enum(["new", "seen", "saved", "hidden"]);

/** Save / hide / mark seen (RLS: users may only change `state` on their own match rows). */
export async function setMatchState(jobId: string, state: z.infer<typeof stateSchema>) {
  const user = await requireUser();
  const s = stateSchema.parse(state);
  const supabase = await createClient();
  await supabase.from("job_matches").update({ state: s }).eq("user_id", user.id).eq("job_id", z.uuid().parse(jobId));
  revalidatePath("/jobs");
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/dashboard");
}

const reportSchema = z.object({ jobId: z.uuid(), reason: z.enum(["asks_for_money", "fake_company", "personal_details", "misleading", "other"]) });

/** "Report scam" (BUILD.md §9.5): stored for review and the scam evaluation set; hides the job for this user. */
export async function reportScam(form: FormData) {
  const user = await requireUser();
  const parsed = reportSchema.safeParse({ jobId: form.get("jobId"), reason: form.get("reason") });
  if (!parsed.success) return;
  const supabase = await createClient();
  await supabase.from("scam_reports").upsert({ user_id: user.id, job_id: parsed.data.jobId, reason: parsed.data.reason }, { onConflict: "user_id,job_id" });
  await supabase.from("job_matches").update({ state: "hidden" }).eq("user_id", user.id).eq("job_id", parsed.data.jobId);
  revalidatePath("/jobs");
}

export type ExplainResult = { ok: true; explanation: MatchExplain } | { ok: false; error: string };

/** Lazy "why this match" (BUILD.md §9.4): generated once, the first time the user opens the job. */
export async function explainMatch(jobId: string): Promise<ExplainResult> {
  const user = await requireUser();
  const id = z.uuid().parse(jobId);
  const supabase = await createClient();
  const [{ data: match }, { data: job }] = await Promise.all([
    supabase.from("job_matches").select("score, breakdown, explanation").eq("user_id", user.id).eq("job_id", id).maybeSingle(),
    supabase.from("jobs").select("title, company, description").eq("id", id).maybeSingle(),
  ]);
  if (!match || !job) return { ok: false, error: "This job isn't in your matches." };
  const cached = matchExplainSchema.safeParse(match.explanation);
  if (cached.success) return { ok: true, explanation: cached.data };

  const [{ prefs }, draft] = await Promise.all([loadPreferences(supabase, user.id), loadConfirmedVault(supabase, user.id)]);
  try {
    const res = await runMatchExplain(
      {
        title: job.title,
        company: job.company,
        description: job.description,
        score: Number(match.score),
        breakdown: match.breakdown as unknown as MatchBreakdown,
        userSkills: vaultSkills(draft).shown,
        userLevel: prefs.seniority,
      },
      user.id,
      defaultRunDeps(),
    );
    await supabase.from("job_matches").update({ explanation: res.output as unknown as Json }).eq("user_id", user.id).eq("job_id", id);
    return { ok: true, explanation: res.output };
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    return { ok: false, error: "We couldn't write this explanation right now." };
  }
}
