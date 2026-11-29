import { allRoutes } from "./router";
import type { Provider, UsageCounts } from "./types";

/**
 * USD per 1M tokens. The ONLY place prices live (BUILD.md §20).
 * Verified 2026-11-28 against the Claude API model table; Grok prices from BUILD.md §18 (re-check when XAI_ENABLED).
 * Groq: $0 on the free plan (D-024). If the Groq account moves to the paid Developer tier, put its real prices here
 * (gpt-oss-20b $0.075/$0.30, gpt-oss-120b $0.15/$0.60 on 2026-11-28) and the spend caps apply again by themselves.
 */
type TokenPrice = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number; // 5-minute cache writes (1.25x input)
  /** Higher rates once the prompt passes `threshold` input tokens. */
  longContext?: { threshold: number; input: number; output: number };
};

export const TOKEN_PRICES: Record<string, TokenPrice> = {
  "anthropic:claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "anthropic:claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    longContext: { threshold: 100_000, input: 0.5, output: 2.5 },
  },
  "anthropic:claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "anthropic:claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "xai:grok-4.3": { input: 1.25, output: 2.5, cacheRead: 1.25, cacheWrite: 1.25 },
  "xai:grok-4.7": { input: 2, output: 6, cacheRead: 2, cacheWrite: 2 },
  "groq:openai/gpt-oss-20b": { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  "groq:openai/gpt-oss-120b": { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

/** USD per single use. */
export const TOOL_PRICES = {
  "anthropic:web_search": 10 / 1000,
  "anthropic:web_fetch": 0,
  "xai:web_search": 5 / 1000,
  "xai:x_search_post": 5 / 1000,
} as const;

export const BATCH_DISCOUNT = 0.5;

export class UnknownModelPriceError extends Error {
  constructor(key: string) {
    super(`No price configured for ${key}. Add it to lib/ai/cost.ts.`);
    this.name = "UnknownModelPriceError";
  }
}

export function computeCostUsd(
  provider: Provider,
  model: string,
  usage: UsageCounts,
  opts: { batch?: boolean } = {},
): number {
  const key = `${provider}:${model}`;
  const price = TOKEN_PRICES[key];
  if (!price) throw new UnknownModelPriceError(key);

  const promptTokens = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const long = price.longContext && promptTokens > price.longContext.threshold ? price.longContext : null;
  const inRate = long ? long.input : price.input;
  const outRate = long ? long.output : price.output;
  const scale = long ? long.input / price.input : 1;

  let tokens =
    (usage.inputTokens * inRate +
      usage.outputTokens * outRate +
      usage.cacheReadTokens * price.cacheRead * scale +
      usage.cacheWriteTokens * price.cacheWrite * scale) /
    1_000_000;
  if (opts.batch) tokens *= BATCH_DISCOUNT;

  const tools =
    provider === "anthropic"
      ? usage.webSearches * TOOL_PRICES["anthropic:web_search"] + usage.webFetches * TOOL_PRICES["anthropic:web_fetch"]
      : provider === "xai"
        ? usage.webSearches * TOOL_PRICES["xai:web_search"] + usage.xPosts * TOOL_PRICES["xai:x_search_post"]
        : 0; // Groq routes use no server tools

  // Round to 1/1,000,000 of a dollar so sums stay stable.
  return Math.round((tokens + tools) * 1_000_000) / 1_000_000;
}

/**
 * A task is free when every route it can take (primary and fallback) has a $0 token price and no server tools.
 * Free tasks can't add spend, so checkQuota skips the dollar budgets for them (D-024); Groq's own free-plan
 * limits are the cap. Unknown tasks and unpriced models are never free.
 */
export function isFreeTask(task: string): boolean {
  const routes = allRoutes(task);
  if (!routes?.length) return false;
  return routes.every((r) => {
    const p = TOKEN_PRICES[`${r.provider}:${r.model}`];
    return Boolean(p) && p.input === 0 && p.output === 0 && p.cacheRead === 0 && p.cacheWrite === 0 && !r.tools?.length;
  });
}
