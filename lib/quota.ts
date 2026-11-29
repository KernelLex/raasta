import { FREE_TASK_LIMITS, type TaskLimit } from "@/config/limits";
import { isFreeTask } from "@/lib/ai/cost";
import { QuotaExceededError } from "@/lib/ai/errors";
import type { TaskName } from "@/lib/ai/router";

export type Budgets = {
  monthlyHardCapUsd: number;
  dailyGlobalUsd: number;
  freeUserMonthlyUsd: number;
  systemDailyUsd: number;
};

export type QuotaDeps = {
  getRole(userId: string): Promise<"user" | "admin" | null>;
  /** Total AI spend since `since`. userId → that user only; excludeAdmins → non-admin users only. */
  spendSince(since: Date, opts?: { userId?: string; excludeAdmins?: boolean; systemOnly?: boolean }): Promise<number>;
  taskCountSince(userId: string, task: string, since: Date): Promise<number>;
  now(): Date;
  /** Burst limit (BUILD.md §16): false when the user started too many AI tasks this minute. Optional in tests. */
  burstOk?(userId: string): Promise<boolean>;
  budgets: Budgets;
  limits: Partial<Record<string, TaskLimit>>;
};

export const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const startOfUtcMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/**
 * Runs before every AI call (BUILD.md §8.4). Throws QuotaExceededError when blocked.
 * Order: monthly hard cap (everyone, admins too) → system/admin pass → task limits →
 * user's monthly budget → daily global budget for non-admins.
 * Free tasks (every route on a $0 price, e.g. the harvester on Groq's free plan, D-024) skip the dollar budgets:
 * they can't add spend, and stopping them at the cap would stop job collection for the rest of the month.
 * Burst and per-task limits still apply to users.
 */
export async function checkQuota(userId: string | null, task: TaskName | string, deps: QuotaDeps): Promise<void> {
  const now = deps.now();
  const monthStart = startOfUtcMonth(now);
  const dayStart = startOfUtcDay(now);
  const free = isFreeTask(task);

  if (!free && (await deps.spendSince(monthStart)) >= deps.budgets.monthlyHardCapUsd) {
    throw new QuotaExceededError("monthly_hard_cap", task);
  }

  // System tasks (market pulse, job extraction, harvester) have their own daily budget.
  if (userId === null) {
    if (!free && (await deps.spendSince(dayStart, { systemOnly: true })) >= deps.budgets.systemDailyUsd) {
      throw new QuotaExceededError("system_daily_budget", task);
    }
    return;
  }

  const role = await deps.getRole(userId);
  if (role === "admin") return;

  if (deps.burstOk && !(await deps.burstOk(userId))) throw new QuotaExceededError("rate_limited", task);

  const limit = deps.limits[task];
  if (limit) {
    if ((await deps.taskCountSince(userId, task, dayStart)) >= limit.day) {
      throw new QuotaExceededError("task_daily_limit", task);
    }
    if ((await deps.taskCountSince(userId, task, monthStart)) >= limit.month) {
      throw new QuotaExceededError("task_monthly_limit", task);
    }
  }

  if (free) return;

  if ((await deps.spendSince(monthStart, { userId })) >= deps.budgets.freeUserMonthlyUsd) {
    throw new QuotaExceededError("user_monthly_budget", task);
  }

  if ((await deps.spendSince(dayStart, { excludeAdmins: true })) >= deps.budgets.dailyGlobalUsd) {
    throw new QuotaExceededError("daily_global_budget", task);
  }
}

export { FREE_TASK_LIMITS };
