"use server";

import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { requireUser } from "@/lib/auth/roles";
import { COUNTRY_CODES, SENIORITY } from "@/lib/preferences/schema";
import { loadPreferences } from "@/lib/preferences/store";
import { askToYearly, currencyFor } from "@/lib/salary/core";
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

const salarySchema = z.object({
  role: z.string().trim().min(2).max(80),
  country: z.string().refine((c) => COUNTRY_CODES.includes(c)),
  city: z.string().trim().max(80).default(""),
  seniority: z.union([z.enum(SENIORITY), z.literal("")]).default(""),
  ask: z.number().positive().max(1e9).nullable().default(null),
});

/** Salary reality check (BUILD.md §14/E2). The ask is stored only with the user's own copy, never in the shared cache. */
export async function startSalaryCheck(input: z.input<typeof salarySchema>): Promise<StartFitResult> {
  const user = await requireUser();
  const parsed = salarySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the role and pay you entered." };
  try {
    await checkQuota(user.id, "salary_explain", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const q = parsed.data;
  const ask = q.ask === null ? null : askToYearly(q.ask, currencyFor(q.country));
  const taskId = await createTask(user.id, "salary_check", "Starting…");
  await inngest.send({ name: EVENTS.salaryRequested, data: { ...q, ask, userId: user.id, taskId } });
  return { ok: true, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}
