import "server-only";
import { FREE_TASK_LIMITS } from "@/config/limits";
import { env } from "@/lib/env";
import type { QuotaDeps } from "@/lib/quota";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Provider, UsageCounts } from "./types";

export type UsageRow = {
  userId: string | null;
  task: string;
  provider: Provider;
  model: string;
  usage: UsageCounts;
  costUsd: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
};

/** One ai_usage row per provider call. Counts and cost only: never prompts or outputs (BUILD.md §16). */
export async function recordUsage(row: UsageRow): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.from("ai_usage").insert({
    user_id: row.userId,
    is_system: row.userId === null, // background work (deleted users' rows also lose user_id, so mark it here)
    task: row.task,
    provider: row.provider,
    model: row.model,
    input_tokens: row.usage.inputTokens,
    output_tokens: row.usage.outputTokens,
    cached_tokens: row.usage.cacheReadTokens,
    tool_calls: {
      web_search: row.usage.webSearches,
      web_fetch: row.usage.webFetches,
      x_posts: row.usage.xPosts,
      cache_write_tokens: row.usage.cacheWriteTokens,
    },
    cost_usd: row.costUsd,
    latency_ms: row.latencyMs,
    ok: row.ok,
    error: row.error ?? null,
  });
  if (error) throw new Error(`recordUsage failed: ${error.message}`);
}

/** Real quota dependencies backed by Postgres functions (supabase/migrations/...0003). */
export const AI_BURST_PER_MINUTE = 20;

export function dbQuotaDeps(): QuotaDeps {
  const admin = createAdminClient();
  const e = env();
  return {
    async getRole(userId) {
      const { data } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
      return data?.role ?? null;
    },
    async spendSince(since, opts = {}) {
      const { data, error } = await admin.rpc("ai_spend_since", {
        p_since: since.toISOString(),
        p_user: opts.userId,
        p_exclude_admins: opts.excludeAdmins ?? false,
        p_system_only: opts.systemOnly ?? false,
      });
      if (error) throw new Error(`ai_spend_since failed: ${error.message}`);
      return Number(data ?? 0);
    },
    // 20 AI calls a minute per user is far above normal use and stops scripted abuse (BUILD.md §16).
    async burstOk(userId) {
      const { data, error } = await admin.rpc("rate_limit_hit", { p_key: `ai:${userId}`, p_limit: AI_BURST_PER_MINUTE, p_window_seconds: 60 });
      return error ? true : data !== false;
    },
    async taskCountSince(userId, task, since) {
      const { data, error } = await admin.rpc("ai_task_count_since", {
        p_user: userId,
        p_task: task,
        p_since: since.toISOString(),
      });
      if (error) throw new Error(`ai_task_count_since failed: ${error.message}`);
      return Number(data ?? 0);
    },
    now: () => new Date(),
    budgets: {
      monthlyHardCapUsd: e.MONTHLY_AI_HARD_CAP_USD,
      dailyGlobalUsd: e.DAILY_GLOBAL_AI_BUDGET_USD,
      freeUserMonthlyUsd: e.FREE_USER_MONTHLY_AI_BUDGET_USD,
      systemDailyUsd: e.SYSTEM_AI_DAILY_BUDGET_USD,
    },
    limits: FREE_TASK_LIMITS,
  };
}
