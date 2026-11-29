import "server-only";
import { env } from "@/lib/env";
import { aiTokenBudget, harvesterFlags } from "@/lib/harvester/runtime";
import { groqTokensToday } from "@/lib/harvester/store";
import { startOfUtcDay } from "@/lib/quota";
import { createAdminClient } from "@/lib/supabase/admin";

/** The admin Harvester panel (BUILD.md §9A.10). Secret key: only call after requireAdmin(). Counts, never post text. */
export async function loadHarvester(now = new Date()) {
  const admin = createAdminClient();
  const day = startOfUtcDay(now).toISOString();
  const week = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  const [sources, stats, stagesToday, runs, tokens, flags, sightingsToday] = await Promise.all([
    admin.from("sources").select("id, kind, handle, status, tier, poll_interval_min, last_success_at, last_error, consecutive_failures, discovered_from, quality").order("kind").order("tier").order("handle").limit(1_000),
    admin.rpc("harvester_source_stats", { p_since: week }),
    admin.from("raw_posts").select("stage").gte("fetched_at", day).limit(20_000),
    admin.from("source_runs").select("id, source_id, started_at, http_status, items_found, items_new, error").not("error", "is", null).order("started_at", { ascending: false }).limit(15),
    groqTokensToday(admin, now),
    harvesterFlags(admin),
    admin.from("job_sightings").select("job_id", { count: "exact", head: true }).gte("seen_at", day),
  ]);

  const byId = new Map((stats.data ?? []).map((s) => [s.source_id, s]));
  const rows = (sources.data ?? []).map((s) => ({ ...s, stats: byId.get(s.id) ?? { posts: 0, job_posts: 0, jobs: 0, scams: 0 } }));
  const stageCounts: Record<string, number> = {};
  for (const r of stagesToday.data ?? []) stageCounts[r.stage] = (stageCounts[r.stage] ?? 0) + 1;
  const handles = new Map(rows.map((s) => [s.id, `${s.kind} · ${s.handle}`]));

  const hasKey = Boolean(env().GROQ_API_KEY);
  const budget = aiTokenBudget();
  const aiState = !flags.harvester ? "Harvester is off" : !hasKey ? "AI off: GROQ_API_KEY is not set" : !flags.harvester_ai ? "AI off: switched off" : tokens >= budget ? "AI paused: today's free allowance is used" : "AI on (Groq free plan)";

  return {
    on: flags.harvester,
    aiState,
    tokens,
    budget,
    stageCounts,
    sightingsToday: sightingsToday.count ?? 0,
    active: rows.filter((s) => s.status === "active"),
    candidates: rows.filter((s) => s.status === "candidate"),
    other: rows.filter((s) => s.status !== "active" && s.status !== "candidate"),
    failures: (runs.data ?? []).map((r) => ({ ...r, source: handles.get(r.source_id ?? "") ?? "removed source" })),
  };
}
