import type { z } from "zod";
import { computeCostUsd } from "./cost";
import { AIOutputError, AIRefusalError, ProviderDisabledError, describeError, isRetryableError } from "./errors";
import { extractJson, trimArraysToSchema } from "./json-schema";
import { allRoutes, resolveRoutes, type TaskName } from "./router";
import type { AIRequest, ModelRoute, ProviderCall, Provider, UsageCounts } from "./types";
import { emptyUsage } from "./types";

export type RunDeps = {
  checkQuota(userId: string | null, task: TaskName): Promise<void>;
  recordUsage(row: {
    userId: string | null;
    task: string;
    provider: Provider;
    model: string;
    usage: UsageCounts;
    costUsd: number;
    latencyMs: number;
    ok: boolean;
    error?: string;
  }): Promise<void>;
  /** groq is wired only when GROQ_API_KEY is set (D-024); without it Groq routes are skipped. */
  providers: Record<"anthropic" | "xai", ProviderCall> & { groq?: ProviderCall };
  xaiEnabled: boolean;
  now(): number;
};

export type RunResult<T> = {
  output: T;
  text: string;
  model: string;
  provider: Provider;
  costUsd: number;
  /** Token and tool counts of the call that produced the output (the harvester paces Groq with these). */
  usage: UsageCounts;
  /** Web search results the answer was built from (empty when no search ran). */
  sources: { url: string; title: string }[];
};

/**
 * The single path to a model (BUILD.md §8.4): quota gate → provider call (SDK retries) →
 * fallback provider on retryable failure → one ai_usage row per call → zod validation.
 * In "prompt" JSON mode a reply that doesn't validate gets one more attempt (D-010).
 */
export async function runAI<S extends z.ZodType | undefined = undefined>(
  args: { task: TaskName; userId: string | null; request: AIRequest; schema?: S },
  deps: RunDeps,
): Promise<RunResult<S extends z.ZodType ? z.infer<S> : string>> {
  type Out = S extends z.ZodType ? z.infer<S> : string;
  const { task, userId, request, schema } = args;

  await deps.checkQuota(userId, task);

  const routes = resolveRoutes(task, { xaiEnabled: deps.xaiEnabled, groqEnabled: Boolean(deps.providers.groq) });
  if (routes.length === 0) throw new ProviderDisabledError(allRoutes(task)?.[0]?.provider ?? "unknown", task);

  let lastError: unknown;
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    try {
      const res = await callWithValidation(route, args, deps);
      return { ...res, output: res.output as Out };
    } catch (err) {
      if (err instanceof AIOutputError || err instanceof AIRefusalError) throw err;
      lastError = err;
      const hasNext = i < routes.length - 1;
      if (!hasNext || !isRetryableError(err)) throw err;
    }
  }
  throw lastError;

  async function callWithValidation(route: ModelRoute, a: typeof args, d: RunDeps) {
    const attempts = schema && route.structured === "prompt" ? 2 : 1;
    let lastOutputError: AIOutputError | undefined;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const started = d.now();
      const call = d.providers[route.provider];
      if (!call) throw new ProviderDisabledError(route.provider, task);
      let result;
      try {
        result = await call(route, request, schema);
      } catch (err) {
        await d.recordUsage({
          userId, task, provider: route.provider, model: route.model, usage: emptyUsage(),
          costUsd: 0, latencyMs: d.now() - started, ok: false, error: describeError(err),
        });
        throw err;
      }

      const costUsd = computeCostUsd(route.provider, result.model, result.usage);
      const base = { userId, task: a.task, provider: route.provider, model: result.model, usage: result.usage, costUsd, latencyMs: d.now() - started };

      if (result.stopReason === "refusal") {
        await d.recordUsage({ ...base, ok: false, error: "refusal" });
        throw new AIRefusalError(task, result.refusalCategory ?? null);
      }

      if (!schema) {
        await d.recordUsage({ ...base, ok: true });
        return { output: result.text as unknown, text: result.text, model: result.model, provider: route.provider, costUsd, usage: result.usage, sources: result.sources ?? [] };
      }

      // A reply cut off at the token limit is incomplete even if it can be repaired into valid JSON: try again.
      if (result.stopReason === "max_tokens" || result.stopReason === "length") {
        await d.recordUsage({ ...base, ok: false, error: "truncated" });
        lastOutputError = new AIOutputError(task, "response was cut off at the token limit");
        continue;
      }

      let parsed: unknown;
      try {
        parsed = route.structured === "prompt" ? extractJson(result.text) : JSON.parse(result.text);
      } catch {
        await d.recordUsage({ ...base, ok: false, error: "invalid_json" });
        lastOutputError = new AIOutputError(task, "response was not JSON");
        continue;
      }
      const validated = schema.safeParse(trimArraysToSchema(parsed, schema));
      if (!validated.success) {
        await d.recordUsage({ ...base, ok: false, error: "schema_mismatch" });
        lastOutputError = new AIOutputError(task, validated.error.issues.map((x) => x.path.join(".")).join(", "));
        continue;
      }
      await d.recordUsage({ ...base, ok: true });
      return { output: validated.data as unknown, text: result.text, model: result.model, provider: route.provider, costUsd, usage: result.usage, sources: result.sources ?? [] };
    }
    throw lastOutputError ?? new AIOutputError(task, "no valid output");
  }
}
