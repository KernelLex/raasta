import type { z } from "zod";
import { computeCostUsd } from "./cost";
import { AIOutputError, AIRefusalError, ProviderDisabledError, describeError, isRetryableError } from "./errors";
import { resolveRoutes, type TaskName } from "./router";
import type { AIRequest, ProviderCall, Provider, UsageCounts } from "./types";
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
  providers: Record<Provider, ProviderCall>;
  xaiEnabled: boolean;
  now(): number;
};

export type RunResult<T> = { output: T; text: string; model: string; provider: Provider; costUsd: number };

/**
 * The single path to a model (BUILD.md §8.4): quota gate → provider call (SDK retries) →
 * fallback provider on retryable failure → one ai_usage row per call → zod validation.
 */
export async function runAI<S extends z.ZodType | undefined = undefined>(
  args: { task: TaskName; userId: string | null; request: AIRequest; schema?: S },
  deps: RunDeps,
): Promise<RunResult<S extends z.ZodType ? z.infer<S> : string>> {
  type Out = S extends z.ZodType ? z.infer<S> : string;
  const { task, userId, request, schema } = args;

  await deps.checkQuota(userId, task);

  const routes = resolveRoutes(task, { xaiEnabled: deps.xaiEnabled });
  if (routes.length === 0) throw new ProviderDisabledError("xai", task);

  let lastError: unknown;
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    const started = deps.now();
    try {
      const result = await deps.providers[route.provider](route, request, schema);
      const costUsd = computeCostUsd(route.provider, result.model, result.usage);
      const base = { userId, task, provider: route.provider, model: result.model, usage: result.usage, costUsd, latencyMs: deps.now() - started };

      if (result.stopReason === "refusal") {
        await deps.recordUsage({ ...base, ok: false, error: "refusal" });
        throw new AIRefusalError(task, result.refusalCategory ?? null);
      }

      if (!schema) {
        await deps.recordUsage({ ...base, ok: true });
        return { output: result.text as Out, text: result.text, model: result.model, provider: route.provider, costUsd };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(result.text);
      } catch {
        await deps.recordUsage({ ...base, ok: false, error: "invalid_json" });
        throw new AIOutputError(task, "response was not JSON");
      }
      const validated = schema.safeParse(parsed);
      if (!validated.success) {
        await deps.recordUsage({ ...base, ok: false, error: "schema_mismatch" });
        throw new AIOutputError(task, validated.error.issues.map((x) => x.path.join(".")).join(", "));
      }
      await deps.recordUsage({ ...base, ok: true });
      return { output: validated.data as Out, text: result.text, model: result.model, provider: route.provider, costUsd };
    } catch (err) {
      if (err instanceof AIOutputError || err instanceof AIRefusalError) throw err;
      lastError = err;
      await deps.recordUsage({
        userId,
        task,
        provider: route.provider,
        model: route.model,
        usage: emptyUsage(),
        costUsd: 0,
        latencyMs: deps.now() - started,
        ok: false,
        error: describeError(err),
      });
      const hasNext = i < routes.length - 1;
      if (!hasNext || !isRetryableError(err)) throw err;
    }
  }
  throw lastError;
}
