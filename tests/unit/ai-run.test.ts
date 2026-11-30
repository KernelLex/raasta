import { describe, expect, it, vi } from "vitest";
import { AIOutputError, AIRefusalError, ProviderDisabledError, QuotaExceededError } from "@/lib/ai/errors";
import { MODELS, resolveRoutes } from "@/lib/ai/router";
import type { RunDeps } from "@/lib/ai/run";
import { runPing } from "@/lib/ai/tasks/ping";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";

const okUsage = { ...emptyUsage(), inputTokens: 100, outputTokens: 20 };

function makeDeps(providers: Partial<Record<"anthropic" | "xai", ProviderCall>>, extra: Partial<RunDeps> = {}) {
  const rows: Parameters<RunDeps["recordUsage"]>[0][] = [];
  const deps: RunDeps = {
    checkQuota: vi.fn(async () => {}),
    recordUsage: vi.fn(async (row) => {
      rows.push(row);
    }),
    providers: {
      anthropic: providers.anthropic ?? (async () => { throw new Error("anthropic not mocked"); }),
      xai: providers.xai ?? (async () => { throw new Error("xai not mocked"); }),
    },
    xaiEnabled: true,
    now: () => 1_000,
    ...extra,
  };
  return { deps, rows };
}

const claudeOk: ProviderCall = async (route) => ({
  text: JSON.stringify({ ok: true, echo: "hello" }),
  model: route.model,
  usage: okUsage,
  stopReason: "end_turn",
});

describe("runAI", () => {
  it("returns validated output and writes one usage row with cost", async () => {
    const { deps, rows } = makeDeps({ anthropic: claudeOk });
    const res = await runPing("hello", "user-1", deps);
    expect(res.output).toEqual({ ok: true, echo: "hello" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: "user-1", task: "ping", provider: "anthropic", model: MODELS.haiku, ok: true });
    expect(rows[0].costUsd).toBeCloseTo((100 * 0.1 + 20 * 0.5) / 1e6, 9);
  });

  it("checks the quota before calling any provider", async () => {
    const provider = vi.fn(claudeOk);
    const { deps } = makeDeps(
      { anthropic: provider },
      { checkQuota: async () => { throw new QuotaExceededError("task_daily_limit", "ping"); } },
    );
    await expect(runPing("hi", "user-1", deps)).rejects.toBeInstanceOf(QuotaExceededError);
    expect(provider).not.toHaveBeenCalled();
  });

  it("rejects output that doesn't match the schema", async () => {
    const bad: ProviderCall = async (r) => ({ text: '{"ok":"yes"}', model: r.model, usage: okUsage, stopReason: "end_turn" });
    const { deps, rows } = makeDeps({ anthropic: bad });
    await expect(runPing("hi", "user-1", deps)).rejects.toBeInstanceOf(AIOutputError);
    expect(rows[0]).toMatchObject({ ok: false, error: "schema_mismatch" });
  });

  it("surfaces refusals", async () => {
    const refuse: ProviderCall = async (r) => ({ text: "", model: r.model, usage: okUsage, stopReason: "refusal", refusalCategory: "cyber" });
    const { deps } = makeDeps({ anthropic: refuse });
    await expect(runPing("hi", "user-1", deps)).rejects.toBeInstanceOf(AIRefusalError);
  });

  it("falls back from Grok to Claude on a retryable error, logging both calls", async () => {
    const grokDown: ProviderCall = async () => { throw Object.assign(new Error("overloaded"), { status: 503 }); };
    const { deps, rows } = makeDeps({ xai: grokDown, anthropic: claudeOk });
    const res = await runPing("hello", "user-1", deps, "ping_grok");
    expect(res.provider).toBe("anthropic");
    expect(rows.map((r) => [r.provider, r.ok])).toEqual([["xai", false], ["anthropic", true]]);
    expect(rows[0].error).toBe("Error (HTTP 503)");
  });

  it("does not fall back on a non-retryable error", async () => {
    const bad: ProviderCall = async () => { throw Object.assign(new Error("bad request"), { status: 400 }); };
    const anthropic = vi.fn(claudeOk);
    const { deps } = makeDeps({ xai: bad, anthropic });
    await expect(runPing("hi", "user-1", deps, "ping_grok")).rejects.toThrow("bad request");
    expect(anthropic).not.toHaveBeenCalled();
  });

  it("skips Grok entirely while XAI_ENABLED=false (D-003)", async () => {
    const xai = vi.fn(claudeOk);
    const { deps } = makeDeps({ xai, anthropic: claudeOk }, { xaiEnabled: false });
    const res = await runPing("hello", "user-1", deps, "ping_grok");
    expect(res.provider).toBe("anthropic");
    expect(xai).not.toHaveBeenCalled();
    expect(resolveRoutes("recruiter_critique", { xaiEnabled: false }).map((r) => r.model)).toEqual([MODELS.haiku]);
  });
});

describe("Groq free plan (D-024)", () => {
  const request = { system: "s", messages: [{ role: "user" as const, content: "x" }] };

  it("has no route without a Groq provider, and never falls back to Claude", async () => {
    const { runAI } = await import("@/lib/ai/run");
    const anthropic = vi.fn(claudeOk);
    const { deps } = makeDeps({ anthropic });
    await expect(runAI({ task: "post_extract", userId: null, request }, deps)).rejects.toBeInstanceOf(ProviderDisabledError);
    expect(anthropic).not.toHaveBeenCalled();
    expect(resolveRoutes("post_extract", { xaiEnabled: true })).toEqual([]);
  });

  it("falls back to the second free model on a 429 and logs both calls at $0", async () => {
    const { runAI } = await import("@/lib/ai/run");
    const groq = vi.fn<ProviderCall>(async (route) => {
      if (route.model === MODELS.groqFast) throw Object.assign(new Error("rate limited"), { status: 429 });
      return { text: "done", model: route.model, usage: okUsage, stopReason: "stop" };
    });
    const { deps, rows } = makeDeps({});
    deps.providers.groq = groq;
    const res = await runAI({ task: "post_extract", userId: null, request }, deps);
    expect(res.model).toBe(MODELS.groqLarge);
    expect(rows.map((r) => [r.provider, r.model, r.ok, r.costUsd])).toEqual([
      ["groq", MODELS.groqFast, false, 0],
      ["groq", MODELS.groqLarge, true, 0],
    ]);
  });
});

describe("prompt JSON mode (D-010)", () => {
  it("retries once when the reply doesn't validate, then succeeds; logs both calls", async () => {
    const { extractJson } = await import("@/lib/ai/json-schema");
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });

    const { z } = await import("zod");
    const { runAI } = await import("@/lib/ai/run");
    const replies = ["not json at all", 'Here you go: {"ok": true, "echo": "hi"}'];
    const provider: ProviderCall = async (route) => ({ text: replies.shift()!, model: route.model, usage: okUsage, stopReason: "end_turn" });
    const { deps, rows } = makeDeps({ anthropic: provider });
    const res = await runAI(
      { task: "parse_resume", userId: "u1", schema: z.object({ ok: z.boolean(), echo: z.string() }), request: { system: "s", messages: [{ role: "user", content: "x" }] } },
      deps,
    );
    expect(res.output).toEqual({ ok: true, echo: "hi" });
    expect(rows.map((r) => [r.ok, r.error ?? null])).toEqual([[false, "invalid_json"], [true, null]]);
  });

  it("repairs a small JSON slip instead of paying for a second attempt", async () => {
    const { extractJson } = await import("@/lib/ai/json-schema");
    expect(extractJson('{"bullet": "Led the "Campus Connect" app", "tech": ["Go", "SQL",],}')).toEqual({ bullet: 'Led the "Campus Connect" app', tech: ["Go", "SQL"] });

    const { z } = await import("zod");
    const { runAI } = await import("@/lib/ai/run");
    const provider: ProviderCall = async (route) => ({ text: '{"ok": true, "echo": "a "quoted" word",}', model: route.model, usage: okUsage, stopReason: "end_turn" });
    const { deps, rows } = makeDeps({ anthropic: provider });
    const res = await runAI(
      { task: "parse_resume", userId: "u1", schema: z.object({ ok: z.boolean(), echo: z.string() }), request: { system: "s", messages: [{ role: "user", content: "x" }] } },
      deps,
    );
    expect(res.output).toEqual({ ok: true, echo: 'a "quoted" word' });
    expect(rows.map((r) => [r.ok, r.error ?? null])).toEqual([[true, null]]);
  });

  it("never repairs a reply that was cut off at the token limit: retries instead", async () => {
    const { z } = await import("zod");
    const { runAI } = await import("@/lib/ai/run");
    const replies = [
      { text: '{"ok": true, "echo": "hi"}', stopReason: "max_tokens" },
      { text: '{"ok": true, "echo": "complete"}', stopReason: "end_turn" },
    ];
    const provider: ProviderCall = async (route) => ({ ...replies.shift()!, model: route.model, usage: okUsage });
    const { deps, rows } = makeDeps({ anthropic: provider });
    const res = await runAI(
      { task: "parse_resume", userId: "u1", schema: z.object({ ok: z.boolean(), echo: z.string() }), request: { system: "s", messages: [{ role: "user", content: "x" }] } },
      deps,
    );
    expect(res.output).toEqual({ ok: true, echo: "complete" });
    expect(rows.map((r) => [r.ok, r.error ?? null])).toEqual([[false, "truncated"], [true, null]]);
  });
});
