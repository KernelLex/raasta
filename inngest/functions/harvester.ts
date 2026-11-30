import { createAdminClient } from "@/lib/supabase/admin";
import { healthAlerts } from "@/lib/harvester/health";
import { readPost, triagePost } from "@/lib/harvester/pipeline";
import { pollSource, sendAlerts } from "@/lib/harvester/poll";
import { harvesterAi, harvesterFlags, harvesterHttp, pipelineDeps, ROBOTS_AGENT, seedSources } from "@/lib/harvester/runtime";
import { createRobots } from "@/lib/harvester/http";
import { candidateDecision, TIER_RANGE } from "@/lib/harvester/schedule";
import { KIND_FLAG, SOURCE_KINDS, type HarvestSource } from "@/lib/harvester/types";
import { activeCountries } from "@/lib/jobs/pipeline";
import { EVENTS, inngest } from "../client";
import { fetchAll } from "@/lib/supabase/paging";

/**
 * The harvester (BUILD.md §9A, DECISIONS.md D-024): free sources, run as Inngest functions inside the app instead
 * of a separate always-on server. Steps return counts only, never post text (Inngest stores step results).
 * Budget: about 600 Inngest steps a day, well inside the free plan.
 */
const SOURCES_PER_TICK = 60;
const SOURCES_PER_STEP = 15;
const TRIAGE_PER_RUN = 300;
const POSTS_PER_READ_STEP = 5;
const READ_STEPS_PER_RUN = 15;
/** Groq's free plan allows 8K tokens a minute per model; stay under it. */
const TOKENS_PER_MINUTE = 6_000;
const STALE_AFTER_HOURS = 72;

/** Every 30 minutes: poll the sources that are due (adaptive intervals decide which). */
export const harvestTick = inngest.createFunction(
  { id: "harvest-tick", triggers: [{ cron: "*/30 * * * *" }, { event: EVENTS.harvestTickRequested }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const plan = await step.run("plan", async () => {
      const admin = createAdminClient();
      const flags = await harvesterFlags(admin);
      if (!flags.harvester) return null;
      const { count } = await admin.from("sources").select("id", { count: "exact", head: true });
      if (!count) await seedSources(admin);
      const kinds = SOURCE_KINDS.filter((k) => flags[KIND_FLAG[k]] !== false);
      if (!kinds.length) return null;
      const { data, error } = await admin.rpc("claim_due_sources", { p_kinds: kinds, p_limit: SOURCES_PER_TICK, p_lease_minutes: 20 });
      if (error) throw new Error(`claim_due_sources: ${error.message}`);
      return { ids: (data ?? []).map((s) => s.id), countries: await activeCountries(admin) };
    });
    if (!plan?.ids.length) return { polled: 0 };

    let newPosts = 0;
    let newJobs = 0;
    for (let i = 0; i < plan.ids.length; i += SOURCES_PER_STEP) {
      const r = await step.run(`poll-${i / SOURCES_PER_STEP}`, async () => {
        const admin = createAdminClient();
        const { data } = await admin.from("sources").select("*").in("id", plan.ids.slice(i, i + SOURCES_PER_STEP));
        const http = harvesterHttp();
        const robots = createRobots(http, ROBOTS_AGENT);
        const results = await Promise.all((data ?? []).map((s) => pollSource(admin, s as unknown as HarvestSource, { http, robots, countries: plan.countries })));
        return { posts: results.reduce((s, x) => s + x.newPosts, 0), jobs: results.reduce((s, x) => s + x.newJobs, 0), failed: results.filter((x) => !x.ok).length };
      });
      newPosts += r.posts;
      newJobs += r.jobs;
    }
    if (newPosts) await step.sendEvent("captured", { name: EVENTS.harvestPostsCaptured, data: { posts: newPosts } });
    if (newJobs) await step.sendEvent("ingested", { name: EVENTS.jobsIngested, data: { inserted: newJobs } });
    return { polled: plan.ids.length, newPosts, newJobs };
  },
);

/** New posts → triage (no AI) → Groq reads the rest, newest first, within the free allowance. */
export const harvestProcess = inngest.createFunction(
  {
    id: "harvest-process",
    triggers: [{ event: EVENTS.harvestPostsCaptured }, { cron: "15 * * * *" }],
    concurrency: { limit: 1 },
    debounce: { period: "2m" },
  },
  async ({ step }) => {
    const triage = await step.run("triage", async () => {
      const admin = createAdminClient();
      const deps = await pipelineDeps(admin, null);
      const posts = await deps.store.postsInStage("captured", TRIAGE_PER_RUN);
      const counts = { duplicate: 0, filtered_out: 0, done: 0, queued_ai: 0, jobs: 0 };
      for (const post of posts) {
        const r = await triagePost(deps, post);
        counts[r.outcome]++;
        counts.jobs += r.outcome === "done" ? r.jobs : 0;
      }
      return counts;
    });

    let read = 0;
    let jobs = triage.jobs;
    for (let i = 0; i < READ_STEPS_PER_RUN; i++) {
      const r = await step.run(`read-${i}`, async () => {
        const admin = createAdminClient();
        const run = await harvesterAi(admin);
        if (!run) return { more: false, posts: 0, jobs: 0 };
        const deps = await pipelineDeps(admin, run);
        const posts = await deps.store.postsInStage("queued_ai", POSTS_PER_READ_STEP);
        const window: { at: number; tokens: number }[] = [];
        let n = 0;
        let made = 0;
        for (const post of posts) {
          // Pace under the per-minute token limit.
          const now = Date.now();
          while (window.length && now - window[0].at > 60_000) window.shift();
          const used = window.reduce((s, w) => s + w.tokens, 0);
          if (used > TOKENS_PER_MINUTE && window.length) await new Promise((res) => setTimeout(res, Math.max(0, 60_000 - (now - window[0].at))));
          const out = await readPost(deps, post);
          window.push({ at: Date.now(), tokens: out.tokens });
          if (out.status === "stop") return { more: false, posts: n, jobs: made };
          n++;
          made += out.jobs;
          if (out.candidates.length) await deps.store.addCandidates(out.candidates.slice(0, 5));
        }
        return { more: posts.length === POSTS_PER_READ_STEP, posts: n, jobs: made };
      });
      read += r.posts;
      jobs += r.jobs;
      if (!r.more) break;
    }

    const stale = await step.run("stale", async () => {
      const { data } = await createAdminClient()
        .from("raw_posts")
        .update({ stage: "stale", processed_at: new Date().toISOString() })
        .eq("stage", "queued_ai")
        .lt("fetched_at", new Date(Date.now() - STALE_AFTER_HOURS * 3_600_000).toISOString())
        .select("id");
      return data?.length ?? 0;
    });
    if (jobs) await step.sendEvent("ingested", { name: EVENTS.jobsIngested, data: { inserted: jobs } });
    return { triage, read, jobs, stale };
  },
);

/** Daily: new seed sources, candidate promotion, yield-drop alerts, old post text purged. */
export const harvestDaily = inngest.createFunction(
  { id: "harvest-daily", triggers: [{ cron: "TZ=Asia/Kolkata 30 3 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const seeded = await step.run("seed", () => seedSources(createAdminClient()));

    const candidates = await step.run("candidates", async () => {
      const admin = createAdminClient();
      const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
      const [cands, { data: stats }] = await Promise.all([
        fetchAll("sources", (from, to) => admin.from("sources").select("id, quality").eq("status", "candidate").order("id").range(from, to)),
        admin.rpc("harvester_source_stats", { p_since: since }),
      ]);
      const byId = new Map((stats ?? []).map((s) => [s.source_id, s]));
      let promoted = 0;
      let paused = 0;
      for (const c of cands) {
        const q = (c.quality ?? {}) as { candidate_since?: string };
        const ageDays = q.candidate_since ? (Date.now() - Date.parse(q.candidate_since)) / 86_400_000 : 0;
        const s = byId.get(c.id);
        const decision = candidateDecision({ ageDays, posts: s?.posts ?? 0, jobPosts: s?.job_posts ?? 0, scams: s?.scams ?? 0 });
        if (decision === "promote") {
          await admin.from("sources").update({ status: "active", tier: "B", poll_interval_min: TIER_RANGE.B.min }).eq("id", c.id);
          promoted++;
        } else if (decision === "pause") {
          await admin.from("sources").update({ status: "paused" }).eq("id", c.id);
          paused++;
        }
      }
      return { promoted, paused };
    });

    const alerts = await step.run("yield", async () => {
      const admin = createAdminClient();
      const weekAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
      const [{ data: sources }, { data: runs }] = await Promise.all([
        admin.from("sources").select("id, kind, handle, quality").eq("status", "active"),
        admin.from("source_runs").select("source_id, started_at, items_new").gte("started_at", weekAgo).limit(20_000),
      ]);
      const dayAgo = Date.now() - 86_400_000;
      let sent = 0;
      for (const s of sources ?? []) {
        const mine = (runs ?? []).filter((r) => r.source_id === s.id);
        const last = mine.filter((r) => Date.parse(r.started_at ?? "") >= dayAgo).reduce((t, r) => t + (r.items_new ?? 0), 0);
        const before = mine.filter((r) => Date.parse(r.started_at ?? "") < dayAgo).reduce((t, r) => t + (r.items_new ?? 0), 0) / 7;
        const a = healthAlerts({ handle: s.handle, kind: s.kind, ok: true, parserSuspect: false, bestItemsEver: Number((s.quality as { best_items?: number })?.best_items ?? 0), consecutiveFailures: 0, yield24h: last, yield7dDailyAvg: before });
        await sendAlerts(a);
        sent += a.length;
      }
      return sent;
    });

    const purged = await step.run("purge", async () => Number((await createAdminClient().rpc("purge_raw_post_text", { p_days: 30 })).data ?? 0));
    return { seeded, ...candidates, alerts, purged };
  },
);
