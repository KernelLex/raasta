import { NonRetriableError } from "inngest";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { runCareerFit } from "@/lib/ai/tasks/career-fit";
import { marketPulseSchema, pulseKey, runMarketPulse, type MarketPulse } from "@/lib/ai/tasks/market-pulse";
import { runResumeScoreRubric } from "@/lib/ai/tasks/resume-score-rubric";
import { loadPreferences } from "@/lib/preferences/store";
import { rubricHash } from "@/lib/scoring/resume-score";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { updateTask } from "@/lib/tasks";
import { loadVaultDraft } from "@/lib/vault/store";
import { EVENTS, inngest } from "../client";

const PULSE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Returns a fresh cached pulse, or researches and caches it (shared by all users). */
async function ensurePulse(role: string, country: string): Promise<MarketPulse | null> {
  const admin = createAdminClient();
  const key = pulseKey(role, country);
  const { data } = await admin.from("market_pulse").select("summary, fetched_at").eq("key", key).maybeSingle();
  if (data?.fetched_at && Date.now() - new Date(data.fetched_at).getTime() < PULSE_TTL_MS) {
    const cached = marketPulseSchema.safeParse(data.summary);
    if (cached.success) return cached.data;
  }
  try {
    const { pulse } = await runMarketPulse(role, country, defaultRunDeps());
    await admin.from("market_pulse").upsert({
      key,
      summary: pulse as unknown as Json,
      citations: pulse.citations as unknown as Json,
      fetched_at: new Date().toISOString(),
    });
    return pulse;
  } catch (err) {
    if (err instanceof QuotaExceededError) return null; // budget reached: no pulse today
    throw err;
  }
}

/** Market research for one (role, country). Triggered when preferences are saved. */
export const marketPulse = inngest.createFunction(
  {
    id: "market-pulse",
    triggers: [{ event: EVENTS.pulseRequested }],
    concurrency: { limit: 2 },
    // One research run per key at a time; repeats within 10 min are dropped.
    idempotency: "event.data.role + '|' + event.data.country",
    retries: 2,
  },
  async ({ event, step }) => {
    const { role, country } = z.object({ role: z.string().min(2).max(80), country: z.string().length(2) }).parse(event.data);
    const ok = await step.run("research", async () => Boolean(await ensurePulse(role, country)));
    return { key: pulseKey(role, country), ok };
  },
);

/** The 15-point AI writing review. Debounced: runs once a minute after the last vault save. */
export const scoreRubric = inngest.createFunction(
  {
    id: "score-rubric",
    triggers: [{ event: EVENTS.vaultSaved }],
    debounce: { key: "event.data.userId", period: "60s" },
    retries: 1,
  },
  async ({ event, step }) => {
    const { userId } = z.object({ userId: z.uuid() }).parse(event.data);
    return step.run("rubric", async () => {
      const admin = createAdminClient();
      const draft = await loadVaultDraft(admin, userId);
      const bullets = draft.experiences.length + draft.projects.length;
      if (bullets === 0) return { skipped: "empty vault" };
      const hash = rubricHash(draft);
      const { data: existing } = await admin.from("resume_scores").select("vault_hash").eq("user_id", userId).maybeSingle();
      if (existing?.vault_hash === hash) return { skipped: "unchanged" };
      try {
        const res = await runResumeScoreRubric(draft, userId, defaultRunDeps());
        await admin.from("resume_scores").upsert({ user_id: userId, vault_hash: hash, rubric: res.output as unknown as Json, computed_at: new Date().toISOString() });
        return { scored: true };
      } catch (err) {
        if (err instanceof QuotaExceededError) return { skipped: err.reason };
        throw err;
      }
    });
  },
);

/** Career Fit v1: pulses for the user's target roles → career_fit → generated_docs. Live progress. */
export const careerFit = inngest.createFunction(
  {
    id: "career-fit",
    triggers: [{ event: EVENTS.careerFitRequested }],
    retries: 1,
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Please try again." });
    },
  },
  async ({ event, step }) => {
    const { userId, taskId } = z.object({ userId: z.uuid(), taskId: z.uuid() }).parse(event.data);

    const roles = await step.run("prepare", async () => {
      await updateTask(taskId, { status: "running", progress: 10, message: "Looking at the job market…" });
      const { prefs, saved } = await loadPreferences(createAdminClient(), userId);
      if (!saved || prefs.target_titles.length === 0) throw new NonRetriableError("no target roles");
      return { titles: prefs.target_titles.slice(0, 2), country: prefs.countries[0] };
    });

    for (const [i, title] of roles.titles.entries()) {
      await step.run(`pulse-${i}`, async () => {
        await updateTask(taskId, { progress: 20 + i * 30, message: `Researching hiring for ${title}…` });
        await ensurePulse(title, roles.country);
        return { ok: true };
      });
    }

    const outcome = await step.run("fit", async () => {
      await updateTask(taskId, { progress: 80, message: "Matching roles to your profile…" });
      const admin = createAdminClient();
      const [draft, { prefs }] = await Promise.all([loadVaultDraft(admin, userId), loadPreferences(admin, userId)]);
      const pulses: { role: string; pulse: MarketPulse }[] = [];
      for (const title of roles.titles) {
        const { data } = await admin.from("market_pulse").select("summary").eq("key", pulseKey(title, roles.country)).maybeSingle();
        const parsed = marketPulseSchema.safeParse(data?.summary);
        if (parsed.success) pulses.push({ role: title, pulse: parsed.data });
      }
      try {
        const { fit } = await runCareerFit(draft, prefs, pulses, userId, defaultRunDeps());
        const sources = pulses.flatMap((p) => p.pulse.citations);
        await admin.from("generated_docs").insert({
          user_id: userId,
          type: "career_fit",
          content: { version: 1, fit, sources, roles: roles.titles, country: roles.country } as unknown as Json,
        });
        return { ok: true as const };
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          await updateTask(taskId, { status: "failed", message: err.userMessage });
          return { ok: false as const };
        }
        throw err;
      }
    });

    if (outcome.ok) await step.run("done", () => updateTask(taskId, { status: "done", progress: 100, message: "Done" }));
    return outcome;
  },
);
