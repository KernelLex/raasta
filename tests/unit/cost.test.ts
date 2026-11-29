import { describe, expect, it } from "vitest";
import { computeCostUsd, isFreeTask, UnknownModelPriceError } from "@/lib/ai/cost";
import { allRoutes, MODELS, ROUTES } from "@/lib/ai/router";
import { emptyUsage } from "@/lib/ai/types";

const usage = (u: Partial<ReturnType<typeof emptyUsage>>) => ({ ...emptyUsage(), ...u });

describe("computeCostUsd", () => {
  it("prices input and output per 1M tokens", () => {
    // 50k*0.1 + 10k*0.5 per 1M (below the 100K long-context tier)
    expect(computeCostUsd("anthropic", MODELS.haiku, usage({ inputTokens: 50_000, outputTokens: 10_000 }))).toBeCloseTo(0.01, 9);
  });

  it("routes every Claude task to Haiku and nothing else (owner rule, D-025)", () => {
    const claude = Object.keys(ROUTES).flatMap((task) => allRoutes(task) ?? []).filter((r) => r.provider === "anthropic");
    expect(claude.length).toBeGreaterThan(20);
    expect([...new Set(claude.map((r) => r.model))]).toEqual([MODELS.haiku]);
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
    expect(computeCostUsd("anthropic", MODELS.haiku, usage({ webSearches: 3 }))).toBeCloseTo(0.03, 9);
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

  it("prices Groq's free plan at $0 (D-024)", () => {
    expect(computeCostUsd("groq", MODELS.groqFast, usage({ inputTokens: 5_000_000, outputTokens: 1_000_000 }))).toBe(0);
    expect(computeCostUsd("groq", MODELS.groqLarge, usage({ inputTokens: 1_000, outputTokens: 1_000 }))).toBe(0);
  });
});

describe("isFreeTask", () => {
  it("is true only when every route, fallback included, costs nothing", () => {
    expect(isFreeTask("post_extract")).toBe(true);
    expect(isFreeTask("scam_judge")).toBe(true);
    // Claude tasks, Grok tasks with Claude fallbacks and unknown names are never free.
    for (const t of ["jd_extract", "tailor_resume", "market_pulse", "recruiter_critique", "not_a_task"]) expect(isFreeTask(t)).toBe(false);
  });

  it("keeps the harvester's tasks off paid models", () => {
    for (const task of ["post_extract", "scam_judge"] as const) {
      const route = ROUTES[task];
      for (const r of [route, route.fallback]) expect(r.provider).toBe("groq");
    }
  });
});
