/**
 * Shared harness for the CS3995 report experiments (see report/README.md).
 *
 * Every model call goes through runAI (lib/ai/run.ts) with the production prompts, schemas and validation.
 * To compare models, only the provider call underneath is swapped; runAI prices the call from the model that
 * actually answered, so costs stay correct. Spend is written to ai_usage under a temporary admin test user: it
 * counts toward the $10 monthly cap (D-002) without using the live app's daily system budget.
 *
 * Load order: scripts call loadEnv() before importing anything from lib/, because lib/env reads process.env.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import type { RunDeps } from "@/lib/ai/run";
import type { ModelRoute, ProviderCall, ProviderResult } from "@/lib/ai/types";

export function loadEnv() {
  config({ path: ".env.local", quiet: true });
}

/**
 * The models compared. Haiku and the two Groq models are the ones the app uses (lib/ai/router.ts).
 * Sonnet is a one-off comparison for this report only: the app itself never routes to it (DECISIONS.md D-025).
 */
export const EXPERIMENT_MODELS = {
  haiku: { provider: "anthropic", id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  sonnet: { provider: "anthropic", id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  oss20: { provider: "groq", id: "openai/gpt-oss-20b", label: "GPT-OSS-20B (Groq)" },
  oss120: { provider: "groq", id: "openai/gpt-oss-120b", label: "GPT-OSS-120B (Groq)" },
} as const;
export type ModelKey = keyof typeof EXPERIMENT_MODELS;

/** Stops the run before experiment spend passes the cap. */
export class Budget {
  spent = 0;
  constructor(readonly capUsd: number) {}
  check() {
    if (this.spent >= this.capUsd) throw new Error(`experiment budget of $${this.capUsd} reached ($${this.spent.toFixed(3)} spent)`);
  }
  add(usd: number) {
    this.spent += usd;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Groq's free plan allows a few thousand tokens a minute: wait and retry on 429 instead of failing the item. */
async function withRateLimitRetry(call: () => Promise<ProviderResult>): Promise<ProviderResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 429 || attempt >= 6) throw err;
      await sleep(15_000 * (attempt + 1));
    }
  }
}

/**
 * RunDeps that send every call to one model. The task's own route still decides max tokens, effort and JSON mode;
 * a task whose route is on another provider is refused (its price and options would not apply).
 */
export async function experimentDeps(model: ModelKey, label: string, budget: Budget, userId: string, override: Partial<ModelRoute> = {}): Promise<RunDeps> {
  const { defaultRunDeps } = await import("@/lib/ai");
  const { callAnthropic } = await import("@/lib/ai/anthropic");
  const { callGroq } = await import("@/lib/ai/groq");
  const base = defaultRunDeps();
  const m = EXPERIMENT_MODELS[model];
  const swap: ProviderCall = (route, request, schema) => {
    if (route.provider !== m.provider) throw new Error(`${label}: task routes to ${route.provider}, but ${model} is a ${m.provider} model`);
    const call = m.provider === "anthropic" ? callAnthropic : callGroq;
    return withRateLimitRetry(() => call({ ...route, model: m.id, ...override }, request, schema));
  };
  return {
    ...base,
    checkQuota: async () => budget.check(),
    recordUsage: async (row) => {
      budget.add(row.costUsd);
      await base.recordUsage({ ...row, userId, task: `exp_${label}` });
    },
    providers: { anthropic: swap, xai: base.providers.xai, groq: swap },
  };
}

/** A temporary admin test user that owns the experiment's ai_usage rows; deleted afterwards. */
export async function withExperimentUser<T>(fn: (userId: string) => Promise<T>): Promise<T> {
  const { admin, createTestUser, deleteTestUsers } = await import("../../tests/integration/helpers");
  const u = await createTestUser("report-exp", { signIn: false });
  await admin.from("profiles").update({ role: "admin" }).eq("id", u.id);
  try {
    return await fn(u.id);
  } finally {
    await deleteTestUsers();
  }
}

/** Runs items with a fixed number of workers, keeping input order in the result. */
export async function pool<I, O>(items: I[], workers: number, fn: (item: I, index: number) => Promise<O>): Promise<O[]> {
  const out = new Array<O>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

export function writeResults(name: string, data: unknown) {
  const dir = path.resolve("report/experiments/results");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  writeFileSync(file, JSON.stringify(data, null, 2));
  return file;
}

/** Binary classification metrics with "scam" as the positive class. */
export function classify(rows: { truth: boolean; predicted: boolean }[]) {
  const tp = rows.filter((r) => r.truth && r.predicted).length;
  const fp = rows.filter((r) => !r.truth && r.predicted).length;
  const fn = rows.filter((r) => r.truth && !r.predicted).length;
  const tn = rows.filter((r) => !r.truth && !r.predicted).length;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return {
    n: rows.length,
    tp, fp, fn, tn,
    accuracy: rows.length ? (tp + tn) / rows.length : 0,
    precision,
    recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    falsePositiveRate: fp + tn ? fp / (fp + tn) : 0,
  };
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
export const stdev = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) : 0;
};
