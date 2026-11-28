import { NonRetriableError } from "inngest";
import { z } from "zod";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { runCareerFitV2 } from "@/lib/ai/tasks/career-fit";
import { runLearningRoadmap } from "@/lib/ai/tasks/learning-roadmap";
import { jobsForRole, MATCH_THRESHOLD, postedPay } from "@/lib/insights/fit";
import { FAMILY_LABEL, roadmapGaps } from "@/lib/insights/skill-demand";
import { loadDemand, loadMatchedJobs, refreshSkillDemand } from "@/lib/insights/store";
import { marketPulseSchema, pulseKey, runMarketPulse, type MarketPulse } from "@/lib/ai/tasks/market-pulse";
import { runResumeScoreRubric } from "@/lib/ai/tasks/resume-score-rubric";
import { loadPreferences } from "@/lib/preferences/store";
import { rubricHash } from "@/lib/scoring/resume-score";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { updateTask } from "@/lib/tasks";
import { loadConfirmedVault } from "@/lib/vault/store";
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
      const draft = await loadConfirmedVault(admin, userId);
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

/**
 * Career Fit v2 (BUILD.md §13, Phase 7): real skill demand + the user's own job matches → career_fit.
 * The model suggests roles; job counts, sample jobs and pay are attached from data, never written by AI.
 */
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

    await step.run("prepare", async () => {
      await updateTask(taskId, { status: "running", progress: 15, message: "Looking at recent jobs…" });
      const { prefs, saved } = await loadPreferences(createAdminClient(), userId);
      if (!saved || prefs.target_titles.length === 0) throw new NonRetriableError("no target roles");
      return { ok: true };
    });

    const outcome = await step.run("fit", async () => {
      await updateTask(taskId, { progress: 50, message: "Matching roles to your profile…" });
      const admin = createAdminClient();
      const [vault, { prefs }] = await Promise.all([loadConfirmedVault(admin, userId), loadPreferences(admin, userId)]);
      const country = prefs.countries[0];
      const views = await loadDemand(admin, { titles: prefs.target_titles, country, city: prefs.cities[0], vault });
      const matches = await loadMatchedJobs(admin, userId);
      const strong = matches.filter((m) => m.score >= MATCH_THRESHOLD);
      const seen = new Set<string>();
      const top = strong
        .filter((m) => {
          const k = `${m.title}|${m.company}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 12);
      const demand = views.map((v) => ({ label: FAMILY_LABEL[v.family] ?? v.family, total: v.total, skills: v.skills }));
      try {
        const { fit } = await runCareerFitV2(vault, prefs, demand, top, strong.length, userId, defaultRunDeps());
        const roles = await Promise.all(
          fit.roles.map(async (r) => {
            const fitting = jobsForRole(r.title, matches);
            let pay = { text: "", source_url: "", source_label: "" };
            const posted = postedPay(fitting);
            if (posted) pay = { ...posted, source_url: "" };
            else {
              const { data } = await admin.from("market_pulse").select("summary").eq("key", pulseKey(r.title, country)).maybeSingle();
              const pulse = marketPulseSchema.safeParse(data?.summary);
              if (pulse.success && pulse.data.typical_pay.text) pay = { ...pulse.data.typical_pay, source_label: "" };
            }
            return { ...r, matching_jobs: fitting.length, typical_pay: pay };
          }),
        );
        await admin.from("generated_docs").insert({
          user_id: userId,
          type: "career_fit",
          content: { version: 2, fit: { roles, next_step: fit.next_step }, demand, matches: strong.length, country, sources: [] } as unknown as Json,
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

/** Skill demand, nightly after the crawl and requirement extraction (BUILD.md §13). */
export const skillDemand = inngest.createFunction(
  { id: "skill-demand", triggers: [{ cron: "TZ=Asia/Kolkata 0 5 * * *" }, { event: EVENTS.skillDemandRequested }], concurrency: { limit: 1 } },
  async ({ step }) => step.run("compute", () => refreshSkillDemand(createAdminClient())),
);

/** Gap → learning roadmap: the top 5 in-demand skills the user lacks, with free resources from web search. */
export const learningRoadmap = inngest.createFunction(
  {
    id: "learning-roadmap",
    triggers: [{ event: EVENTS.roadmapRequested }],
    retries: 1,
    onFailure: async ({ event }) => {
      const taskId = (event.data.event.data as { taskId?: string }).taskId;
      if (taskId) await updateTask(taskId, { status: "failed", message: "Something went wrong. Please try again." });
    },
  },
  async ({ event, step }) => {
    const { userId, taskId } = z.object({ userId: z.uuid(), taskId: z.uuid() }).parse(event.data);
    const outcome = await step.run("roadmap", async () => {
      await updateTask(taskId, { status: "running", progress: 20, message: "Finding free resources…" });
      const admin = createAdminClient();
      const [vault, { prefs }] = await Promise.all([loadConfirmedVault(admin, userId), loadPreferences(admin, userId)]);
      const country = prefs.countries[0];
      const [view] = await loadDemand(admin, { titles: prefs.target_titles.slice(0, 1), country, city: prefs.cities[0], vault }, 25);
      const gaps = roadmapGaps(view);
      if (!gaps.length) {
        await updateTask(taskId, { status: "failed", message: "You already have the most asked-for skills. Nice work." });
        return { ok: false as const };
      }
      try {
        const role = prefs.target_titles[0];
        const { roadmap, sources } = await runLearningRoadmap({ role, country, gaps }, userId, defaultRunDeps());
        await admin.from("generated_docs").insert({
          user_id: userId,
          type: "learning_roadmap",
          content: { version: 1, role, country, gaps, roadmap, sources: sources.slice(0, 30) } as unknown as Json,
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
