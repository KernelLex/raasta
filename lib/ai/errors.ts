export type QuotaReason =
  | "monthly_hard_cap"
  | "daily_global_budget"
  | "user_monthly_budget"
  | "task_daily_limit"
  | "task_monthly_limit"
  | "system_daily_budget"
  | "rate_limited";

const QUOTA_MESSAGES: Record<QuotaReason, string> = {
  monthly_hard_cap: "AI features are paused for the rest of this month. They'll be back on the 1st.",
  daily_global_budget: "We've hit today's limit for AI features. Please try again tomorrow.",
  user_monthly_budget: "You've used this month's free AI allowance. It resets on the 1st.",
  task_daily_limit: "You've reached today's limit for this. Try again tomorrow.",
  task_monthly_limit: "You've reached this month's limit for this. It resets on the 1st.",
  system_daily_budget: "Background research is paused for today. It picks up again tomorrow.",
  rate_limited: "You're going a bit fast. Wait a minute and try again.",
};

/** Thrown by checkQuota before any provider call. The UI shows `userMessage`. */
export class QuotaExceededError extends Error {
  readonly reason: QuotaReason;
  readonly task: string;
  readonly userMessage: string;
  constructor(reason: QuotaReason, task: string) {
    super(`Quota exceeded (${reason}) for task ${task}`);
    this.name = "QuotaExceededError";
    this.reason = reason;
    this.task = task;
    this.userMessage = QUOTA_MESSAGES[reason];
  }
}

/** The model answered, but not in the shape we asked for. */
export class AIOutputError extends Error {
  constructor(task: string, detail: string) {
    super(`AI output for ${task} failed validation: ${detail}`);
    this.name = "AIOutputError";
  }
}

/** The model declined the request (stop_reason "refusal"). */
export class AIRefusalError extends Error {
  readonly category: string | null;
  constructor(task: string, category: string | null) {
    super(`AI refused task ${task}${category ? ` (${category})` : ""}`);
    this.name = "AIRefusalError";
    this.category = category;
  }
}

/** Provider is turned off by config (e.g. XAI_ENABLED=false) and no fallback exists. */
export class ProviderDisabledError extends Error {
  constructor(provider: string, task: string) {
    super(`Provider ${provider} is disabled and task ${task} has no fallback`);
    this.name = "ProviderDisabledError";
  }
}

/** 429, 5xx, overloaded and network errors are worth a fallback provider. */
export function isRetryableError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const status = (err as { status?: unknown }).status;
  if (typeof status === "number") return status === 429 || status === 408 || status === 409 || status >= 500;
  const name = (err as { name?: unknown }).name;
  return typeof name === "string" && /connection|timeout/i.test(name);
}

/** Short, PII-free description for ai_usage.error (never the prompt or response). */
export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const status = (err as { status?: unknown }).status;
    return typeof status === "number" ? `${err.name} (HTTP ${status})` : err.name;
  }
  return "UnknownError";
}
