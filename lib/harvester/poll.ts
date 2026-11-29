import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { normalizePosting } from "@/lib/jobs/types";
import { recordError, scrub } from "@/lib/monitoring/errors";
import type { Database } from "@/lib/supabase/database.types";
import { pollApi } from "./adapters/apis";
import { pollCareerPage } from "./adapters/career";
import { pollFeed } from "./adapters/feed";
import { pollTelegram } from "./adapters/telegram";
import { healthAlerts, type HealthAlert } from "./health";
import type { HttpGet } from "./http";
import { describeSource } from "./pipeline";
import { CANDIDATE_INTERVAL_MIN, failureBackoffMinutes, nextInterval } from "./schedule";
import { dbStore, saveSourcePoll } from "./store";
import type { HarvestSource, PollResult } from "./types";

type Admin = SupabaseClient<Database>;

/** Per-poll cap on new candidate sources, so one noisy page can't flood the list. */
const MAX_CANDIDATES_PER_POLL = 10;

export function runAdapter(source: HarvestSource, http: HttpGet, robots: (url: string) => Promise<boolean>): Promise<PollResult> {
  if (source.kind === "telegram_public") return pollTelegram(source, http);
  if (source.kind === "blog_feed") return pollFeed(source, http, robots);
  if (source.kind === "aggregator_api") return pollApi(source, http);
  return pollCareerPage(source, http, robots);
}

export type PollSummary = { sourceId: string; ok: boolean; newPosts: number; newJobs: number; alerts: number };

/**
 * One poll of one source (§9A.1): fetch → parse → raw_posts / jobs → cursor → source_runs → next_poll_at.
 * Returns counts only (Inngest stores step results).
 */
export async function pollSource(admin: Admin, source: HarvestSource, ctx: { http: HttpGet; robots: (url: string) => Promise<boolean>; countries: string[] }): Promise<PollSummary> {
  const store = dbStore(admin);
  const info = describeSource(source.kind, source.handle, null);
  const started = new Date().toISOString();
  const best = Number(source.quality.best_items ?? 0);
  try {
    const result = await runAdapter(source, ctx.http, ctx.robots);
    const newPosts = await store.insertPosts(source, result.posts);
    const jobs = result.postings.flatMap((p) => {
      const n = normalizePosting({ ...p, extra: { ...p.extra, place: info.place } }, ctx.countries);
      return n ? [n] : [];
    });
    const ingested = jobs.length ? await store.ingestJobs(jobs) : [];
    const newJobs = ingested.filter((r) => r.created).length;
    await store.addBoards(result.boards, `harvester:${info.place}`);
    await store.addCandidates(result.candidates.slice(0, MAX_CANDIDATES_PER_POLL));

    const items = result.posts.length + result.postings.length;
    const status = result.status ?? source.status;
    const interval = status === "candidate" ? CANDIDATE_INTERVAL_MIN : nextInterval(source.tier, source.poll_interval_min, newPosts + newJobs);
    const quality = { ...source.quality, last_items: items, best_items: Math.max(best, items), last_poll_at: new Date().toISOString() };
    await saveSourcePoll(admin, source, { status, cursor: result.cursor, interval, nextPollAt: new Date(Date.now() + interval * 60_000), ok: true, failures: 0, quality });
    await admin.from("source_runs").insert({ source_id: source.id, started_at: started, finished_at: new Date().toISOString(), http_status: result.httpStatus, items_found: items, items_new: newPosts + newJobs });

    const alerts = healthAlerts({ handle: source.handle, kind: source.kind, ok: true, parserSuspect: Boolean(result.parserSuspect), bestItemsEver: best, consecutiveFailures: 0 });
    await sendAlerts(alerts);
    return { sourceId: source.id, ok: true, newPosts, newJobs, alerts: alerts.length };
  } catch (err) {
    const failures = source.consecutive_failures + 1;
    const status = (err as { status?: number }).status;
    // A site that keeps refusing us is marked blocked, never worked around (§9A.9).
    const blocked = (status === 403 || status === 451) && failures >= 3;
    const message = scrub(err instanceof Error ? err.message : String(err));
    const backoff = failureBackoffMinutes(failures);
    await saveSourcePoll(admin, source, { status: blocked ? "blocked" : undefined, interval: source.poll_interval_min, nextPollAt: new Date(Date.now() + backoff * 60_000), ok: false, error: message, failures, quality: source.quality });
    await admin.from("source_runs").insert({ source_id: source.id, started_at: started, finished_at: new Date().toISOString(), http_status: status ?? null, error: message });
    const alerts = healthAlerts({ handle: source.handle, kind: source.kind, ok: false, parserSuspect: false, bestItemsEver: best, consecutiveFailures: failures });
    await sendAlerts(alerts);
    return { sourceId: source.id, ok: false, newPosts: 0, newJobs: 0, alerts: alerts.length };
  }
}

/** Alerts go to app_errors (admin dashboard) and, if configured, to the owner's own Telegram bot. */
export async function sendAlerts(alerts: HealthAlert[]) {
  for (const a of alerts) {
    await recordError({ kind: "harvester", path: a.code, error: new Error(a.message) });
    const e = env();
    if (e.ALERT_TELEGRAM_BOT_TOKEN && e.ALERT_TELEGRAM_CHAT_ID) {
      await fetch(`https://api.telegram.org/bot${e.ALERT_TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: e.ALERT_TELEGRAM_CHAT_ID, text: `Raasta harvester: ${a.message}` }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});
    }
  }
}
