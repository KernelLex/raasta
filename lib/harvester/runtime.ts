import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import seeds from "@/data/harvester-sources.json";
import { defaultRunDeps } from "@/lib/ai";
import type { RunDeps } from "@/lib/ai/run";
import { env } from "@/lib/env";
import { fetchAtsPosting } from "@/lib/jobs/external";
import { activeCountries } from "@/lib/jobs/pipeline";
import type { Database } from "@/lib/supabase/database.types";
import { createHttp, createRobots, type HttpGet } from "./http";
import { JOB_BLOGS } from "./links";
import { describeSource, type PipelineDeps, type SourceInfo } from "./pipeline";
import { TIER_RANGE } from "./schedule";
import { dbStore, groqTokensToday } from "./store";
import { SOURCE_KINDS, type SourceKind, type Tier } from "./types";

type Admin = SupabaseClient<Database>;

/** Robots.txt user-agent token (the full user agent is HARVESTER_USER_AGENT). */
export const ROBOTS_AGENT = "RaastaBot";

export function harvesterHttp(): HttpGet {
  return createHttp({ userAgent: env().HARVESTER_USER_AGENT });
}

/** harvester* feature flags (admin kill switches). Missing flags count as on, except the AI switch needs its key too. */
export async function harvesterFlags(admin: Admin): Promise<Record<string, boolean>> {
  const { data } = await admin.from("feature_flags").select("key, enabled").like("key", "harvester%");
  const flags: Record<string, boolean> = { harvester: true, harvester_telegram: true, harvester_feeds: true, harvester_apis: true, harvester_career_pages: true, harvester_ai: true };
  for (const f of data ?? []) flags[f.key] = f.enabled;
  return flags;
}

/**
 * AI for the harvester: Groq only, and only while the flag is on, the key exists and today's token budget lasts
 * (D-024). Returns null otherwise; posts then wait in queued_ai.
 */
export async function harvesterAi(admin: Admin): Promise<RunDeps | null> {
  const e = env();
  if (!e.GROQ_API_KEY) return null;
  const flags = await harvesterFlags(admin);
  if (!flags.harvester || !flags.harvester_ai) return null;
  if ((await groqTokensToday(admin)) >= aiTokenBudget()) return null;
  return defaultRunDeps();
}

/** Both Groq models together (each has its own free allowance). */
export const aiTokenBudget = () => env().HARVESTER_GROQ_DAILY_TOKENS * 2;

export async function pipelineDeps(admin: Admin, run: RunDeps | null): Promise<PipelineDeps> {
  const http = harvesterHttp();
  const { data: feeds } = await admin.from("sources").select("handle").eq("kind", "blog_feed");
  const aggregatorHosts = new Set([...JOB_BLOGS, ...(feeds ?? []).flatMap((f) => {
    try {
      return [new URL(f.handle).hostname.replace(/^www\./, "")];
    } catch {
      return [];
    }
  })]);
  const cache = new Map<string, Promise<SourceInfo>>();
  const unknown: SourceInfo = describeSource("telegram_public", "unknown", "IN");
  return {
    store: dbStore(admin),
    http,
    robots: createRobots(http, ROBOTS_AGENT),
    fetchAts: (ats, token, jobId) => fetchAtsPosting(ats, token, jobId),
    run,
    countries: await activeCountries(admin),
    aggregatorHosts,
    sourceInfo: (id) => {
      if (!id) return Promise.resolve(unknown);
      let p = cache.get(id);
      if (!p) {
        p = Promise.resolve(admin.from("sources").select("kind, handle, country_hint").eq("id", id).maybeSingle()).then(({ data }) =>
          data ? describeSource(data.kind as SourceKind, data.handle, data.country_hint) : unknown,
        );
        cache.set(id, p);
      }
      return p;
    },
  };
}

type Seed = { handle: string; tier: Tier };

/** Adds seed sources that aren't there yet; never changes existing ones (an admin may have paused them). */
export async function seedSources(admin: Admin): Promise<number> {
  const rows = SOURCE_KINDS.flatMap((kind) =>
    ((seeds as unknown as Record<string, Seed[]>)[kind] ?? []).map((s) => ({
      kind,
      handle: kind === "telegram_public" ? s.handle.toLowerCase() : s.handle,
      tier: s.tier,
      status: "active",
      poll_interval_min: TIER_RANGE[s.tier].min,
      discovered_from: "seed",
      country_hint: kind === "aggregator_api" ? null : "IN",
    })),
  );
  if (!rows.length) return 0;
  const { data, error } = await admin.from("sources").upsert(rows, { onConflict: "kind,handle", ignoreDuplicates: true }).select("id");
  if (error) throw new Error(`seed sources: ${error.message}`);
  return data?.length ?? 0;
}
