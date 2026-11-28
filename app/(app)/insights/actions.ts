"use server";

import { EVENTS, inngest } from "@/inngest/client";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { requireUser } from "@/lib/auth/roles";
import { loadPreferences } from "@/lib/preferences/store";
import { checkQuota } from "@/lib/quota";
import { createClient } from "@/lib/supabase/server";
import { createTask } from "@/lib/tasks";

export type StartFitResult = { ok: true; task: { id: string; status: string; progress: number; message: string } } | { ok: false; error: string };

export async function startCareerFit(): Promise<StartFitResult> {
  const user = await requireUser();
  const { prefs, saved } = await loadPreferences(await createClient(), user.id);
  if (!saved || prefs.target_titles.length === 0) return { ok: false, error: "Add the roles you want in Settings first." };
  try {
    await checkQuota(user.id, "career_fit", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const taskId = await createTask(user.id, "career_fit", "Starting…");
  await inngest.send({ name: EVENTS.careerFitRequested, data: { userId: user.id, taskId } });
  return { ok: true, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}

/** Gap → learning roadmap (BUILD.md §13). Needs skill-demand data for the first target role. */
export async function startLearningRoadmap(): Promise<StartFitResult> {
  const user = await requireUser();
  const { prefs, saved } = await loadPreferences(await createClient(), user.id);
  if (!saved || prefs.target_titles.length === 0) return { ok: false, error: "Add the roles you want in Settings first." };
  try {
    await checkQuota(user.id, "learning_roadmap", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const taskId = await createTask(user.id, "learning_roadmap", "Starting…");
  await inngest.send({ name: EVENTS.roadmapRequested, data: { userId: user.id, taskId } });
  return { ok: true, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}
