import { z } from "zod";
import { collectBatch, submitBatch } from "@/lib/ai/batch";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps, recordUsage } from "@/lib/ai/metering";
import { jdExtractRequest, jdExtractSchema, type JdExtract } from "@/lib/ai/tasks/jd-extract";
import { activeCountries, crawlBoard, embedJobs, recomputeMatches, runAggregators, usersWithPreferences } from "@/lib/jobs/pipeline";
import { checkQuota } from "@/lib/quota";
import { canonicalizeSkills } from "@/lib/skills/canonical";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { EVENTS, inngest } from "../client";
import { fetchAll } from "@/lib/supabase/paging";
import { settleMatchTasks } from "@/lib/jobs/match-task";

/**
 * Job data pipeline (BUILD.md §9.3). Steps return counts only. From Phase 3b the harvester service
 * takes over polling; these normalise/embed/match steps stay.
 */
const BOARDS_PER_STEP = 8;
const EMBED_PER_STEP = 200;
const EXTRACT_PER_RUN = 300;
const EST_EXTRACT_COST_USD = 0.0003; // per job, Haiku batch (BUILD.md §18)

/** Nightly crawl of every active employer board. */
export const crawlBoards = inngest.createFunction(
  { id: "crawl-boards", triggers: [{ cron: "TZ=Asia/Kolkata 0 2 * * *" }, { event: EVENTS.jobsCrawlRequested }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const plan = await step.run("plan", async () => {
      const admin = createAdminClient();
      const boards = await fetchAll("ats_boards", (from, to) => admin.from("ats_boards").select("id, company, ats_type, token").eq("active", true).order("id").range(from, to));
      return { boards, countries: await activeCountries(admin) };
    });

    let inserted = 0;
    for (let i = 0; i < plan.boards.length; i += BOARDS_PER_STEP) {
      const r = await step.run(`crawl-${i / BOARDS_PER_STEP}`, async () => {
        const admin = createAdminClient();
        const chunk = plan.boards.slice(i, i + BOARDS_PER_STEP);
        const results = await Promise.all(chunk.map((b) => crawlBoard(admin, b, plan.countries)));
        return { inserted: results.reduce((s, x) => s + x.inserted, 0) };
      });
      inserted += r.inserted;
    }
    const expired = await step.run("expire", async () => Number((await createAdminClient().rpc("expire_old_jobs")).data ?? 0));
    await step.sendEvent("ingested", { name: EVENTS.jobsIngested, data: { inserted } });
    return { boards: plan.boards.length, inserted, expired };
  },
);

/** JSearch + Adzuna via the query planner, every 6 hours, within daily caps. */
export const pollAggregators = inngest.createFunction(
  { id: "poll-aggregators", triggers: [{ cron: "0 */6 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const r = await step.run("poll", () => runAggregators(createAdminClient()));
    const inserted = Object.values(r.summary).reduce((s, x) => s + x.inserted, 0);
    if (inserted > 0) await step.sendEvent("ingested", { name: EVENTS.jobsIngested, data: { inserted } });
    return r;
  },
);

/** After any ingest: embed new jobs, then recompute every user's matches, then extract requirements. */
export const processIngested = inngest.createFunction(
  { id: "process-ingested", triggers: [{ event: EVENTS.jobsIngested }], debounce: { period: "5m" }, concurrency: { limit: 1 } },
  async ({ step }) => {
    let embedded = 0;
    for (let i = 0; i < 40; i++) {
      const n = await step.run(`embed-${i}`, () => embedJobs(createAdminClient(), EMBED_PER_STEP));
      embedded += n;
      if (n < EMBED_PER_STEP) break;
    }
    const users = await step.run("users", () => usersWithPreferences(createAdminClient()));
    if (users.length) await step.sendEvent("match-users", users.map((userId) => ({ name: EVENTS.jobsMatchUser, data: { userId } })));
    await step.sendEvent("extract", { name: EVENTS.jobsExtractRequested, data: {} });
    return { embedded, users: users.length };
  },
);

/**
 * Recompute one user's matches. Sent after ingests, preference changes and vault saves. Person-started rematches
 * carry a `match_jobs` task (lib/jobs/match-task.ts); this run settles every one created before it started.
 */
export const matchUser = inngest.createFunction(
  {
    id: "match-user",
    triggers: [{ event: EVENTS.jobsMatchUser }],
    debounce: { key: "event.data.userId", period: "10s" },
    concurrency: { limit: 3 },
    onFailure: async ({ event }) => {
      const d = event.data.event.data as { userId?: string };
      if (d.userId) await settleMatchTasks(createAdminClient(), d.userId, new Date().toISOString(), { status: "failed", progress: 100, message: "We couldn't update your matches. Save your preferences again to retry." });
    },
  },
  async ({ event, step }) => {
    const { userId } = z.object({ userId: z.uuid(), taskId: z.uuid().optional() }).parse(event.data);
    const startedAt = await step.run("start", async () => {
      const at = new Date().toISOString();
      await settleMatchTasks(createAdminClient(), userId, at, { status: "running", progress: 40, message: "Scoring every open job against your vault" });
      return at;
    });
    const result = await step.run("match", () => recomputeMatches(createAdminClient(), userId));
    await step.run("done", () => settleMatchTasks(createAdminClient(), userId, startedAt, { status: "done", progress: 100, message: "kept" in result ? `${result.kept} jobs matched` : "Add your preferences to see matches" }));
    return result;
  },
);

/** jd_extract via the Batch API, only for jobs someone is actually matched to (keeps AI spend small). */
export const extractRequirements = inngest.createFunction(
  { id: "extract-requirements", triggers: [{ event: EVENTS.jobsExtractRequested }, { cron: "TZ=Asia/Kolkata 0 4 * * *" }], concurrency: { limit: 1 }, debounce: { period: "10m" } },
  async ({ step }) => {
    const submitted = await step.run("submit", async () => {
      const admin = createAdminClient();
      const { data: matched } = await admin.from("job_matches").select("job_id").order("score", { ascending: false }).limit(5000);
      const ids = [...new Set((matched ?? []).map((m) => m.job_id))];
      if (!ids.length) return null;
      const { data: jobs } = await admin.from("jobs").select("id, title, company, description").in("id", ids.slice(0, 2000)).is("req", null).eq("is_active", true).limit(EXTRACT_PER_RUN);
      if (!jobs?.length) return null;
      // System budget: shrink the batch to what today's budget still allows.
      const deps = dbQuotaDeps();
      try {
        await checkQuota(null, "jd_extract", deps);
      } catch (err) {
        if (err instanceof QuotaExceededError) return null;
        throw err;
      }
      const day = new Date();
      day.setUTCHours(0, 0, 0, 0);
      const left = deps.budgets.systemDailyUsd - (await deps.spendSince(day, { systemOnly: true }));
      const n = Math.min(jobs.length, Math.floor(left / EST_EXTRACT_COST_USD));
      if (n <= 0) return null;
      const batchId = await submitBatch("jd_extract", jobs.slice(0, n).map((j) => ({ customId: j.id, request: jdExtractRequest(j) })), jdExtractSchema);
      return { batchId, count: n };
    });
    if (!submitted) return { skipped: true };

    for (let i = 0; i < 48; i++) {
      await step.sleep(`wait-${i}`, i < 6 ? "1m" : "5m");
      const done = await step.run(`collect-${i}`, async () => {
        const outcome = await collectBatch<JdExtract>("jd_extract", submitted.batchId, jdExtractSchema);
        if (outcome.status !== "ended") return null;
        const admin = createAdminClient();
        let saved = 0;
        for (const r of outcome.results) {
          await recordUsage({ userId: null, task: "jd_extract", provider: "anthropic", model: outcome.model, usage: r.usage, costUsd: r.costUsd, latencyMs: 0, ok: Boolean(r.output), error: r.error });
          if (!r.output) continue;
          const req = r.output;
          const { data: job } = await admin.from("jobs").select("skills, seniority, employment_type").eq("id", r.customId).single();
          const skills = canonicalizeSkills([...req.must_have_skills, ...req.nice_to_have_skills, ...(job?.skills ?? [])]);
          const el = req.eligibility;
          await admin
            .from("jobs")
            .update({
              req: req as unknown as Json,
              skills,
              years_min: req.years_min,
              years_max: req.years_max,
              seniority: req.seniority !== "unknown" ? req.seniority : (job?.seniority ?? null),
              employment_type: req.employment_type !== "unknown" ? req.employment_type : (job?.employment_type ?? null),
              eligibility: el.batches.length || el.branches.length || el.degrees.length || el.min_cgpa ? (el as unknown as Json) : null,
              embedding: null, // re-embed with the extracted must-haves and responsibilities
            })
            .eq("id", r.customId);
          saved++;
        }
        return { saved };
      });
      if (done) {
        await step.sendEvent("reprocess", { name: EVENTS.jobsIngested, data: { inserted: 0, extracted: done.saved } });
        return { batch: submitted.batchId, ...done };
      }
    }
    return { batch: submitted.batchId, timedOut: true };
  },
);
