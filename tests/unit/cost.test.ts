import { describe, expect, it } from "vitest";
import { computeCostUsd, UnknownModelPriceError } from "@/lib/ai/cost";
import { MODELS, ROUTES } from "@/lib/ai/router";
import { emptyUsage } from "@/lib/ai/types";

const usage = (u: Partial<ReturnType<typeof emptyUsage>>) => ({ ...emptyUsage(), ...u });

describe("computeCostUsd", () => {
  it("prices Sonnet input and output per 1M tokens", () => {
    expect(computeCostUsd("anthropic", MODELS.sonnet, usage({ inputTokens: 1_000_000, outputTokens: 100_000 }))).toBeCloseTo(3, 6);
  });

  it("prices Haiku, including cache reads and writes", () => {
    const cost = computeCostUsd("anthropic", MODELS.haiku, usage({ inputTokens: 10_000, outputTokens: 2_000, cacheReadTokens: 50_000, cacheWriteTokens: 4_000 }));
    // 10k*0.1 + 2k*0.5 + 50k*0.01 + 4k*0.125, all per 1M
    expect(cost).toBeCloseTo((1_000 + 1_000 + 500 + 500) / 1_000_000, 9);
  });

  it("switches Haiku to long-context rates above 100K prompt tokens", () => {
    const cost = computeCostUsd("anthropic", MODELS.haiku, usage({ inputTokens: 200_000, outputTokens: 1_000 }));
    expect(cost).toBeCloseTo(200_000 * 0.5 / 1e6 + 1_000 * 2.5 / 1e6, 9);
  });

  it("adds $0.01 per Claude web search and $0.005 per Grok post", () => {
    expect(computeCostUsd("anthropic", MODELS.sonnet, usage({ webSearches: 3 }))).toBeCloseTo(0.03, 9);
    expect(computeCostUsd("xai", MODELS.grok, usage({ xPosts: 10, webSearches: 2 }))).toBeCloseTo(0.06, 9);
  });

  it("halves token cost for the Batch API", () => {
    const u = usage({ inputTokens: 50_000 }); // below Haiku's 100K long-context tier
    expect(computeCostUsd("anthropic", MODELS.haiku, u, { batch: true })).toBeCloseTo(0.0025, 9);
  });

  it("refuses to guess an unknown model's price", () => {
    expect(() => computeCostUsd("anthropic", "claude-mystery", emptyUsage())).toThrow(UnknownModelPriceError);
  });

  it("has a price for every model the router can use", () => {
    for (const route of Object.values(ROUTES)) {
      const routes = "fallback" in route && route.fallback ? [route, route.fallback] : [route];
      for (const r of routes) expect(() => computeCostUsd(r.provider, r.model, emptyUsage())).not.toThrow();
    }
  });
});
