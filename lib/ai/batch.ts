import "server-only";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { getAnthropicClient } from "./anthropic";
import { computeCostUsd } from "./cost";
import { trimArraysToSchema } from "./json-schema";
import { ROUTES, type TaskName } from "./router";
import type { AIRequest, UsageCounts } from "./types";
import { emptyUsage } from "./types";

/**
 * Message Batches API (BUILD.md §8.1: jd_extract nightly at 50% off). System tasks only (userId null).
 * The caller checks the quota before submitting; each result writes its own ai_usage row at the batch rate.
 */
export type BatchItem = { customId: string; request: AIRequest };

export async function submitBatch(task: TaskName, items: BatchItem[], schema: z.ZodType): Promise<string> {
  const route = ROUTES[task];
  if (route.provider !== "anthropic") throw new Error(`batch only supports Claude tasks, got ${task}`);
  const client = getAnthropicClient();
  const batch = await client.messages.batches.create({
    requests: items.map((it) => ({
      custom_id: it.customId,
      params: {
        model: route.model,
        max_tokens: route.maxTokens,
        system: [{ type: "text" as const, text: it.request.system, ...(it.request.cacheSystem ? { cache_control: { type: "ephemeral" as const } } : {}) }],
        messages: it.request.messages.map((m) => ({ role: m.role, content: m.content })),
        output_config: { ...(route.effort ? { effort: route.effort } : {}), format: zodOutputFormat(schema) },
      },
    })),
  });
  return batch.id;
}

export type BatchOutcome<T> =
  | { status: "in_progress" }
  | { status: "ended"; results: { customId: string; output: T | null; error?: string; usage: UsageCounts; costUsd: number }[]; model: string };

export async function collectBatch<T>(task: TaskName, batchId: string, schema: z.ZodType<T>): Promise<BatchOutcome<T>> {
  const client = getAnthropicClient();
  const batch = await client.messages.batches.retrieve(batchId);
  if (batch.processing_status !== "ended") return { status: "in_progress" };
  const route = ROUTES[task];
  const results: { customId: string; output: T | null; error?: string; usage: UsageCounts; costUsd: number }[] = [];
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== "succeeded") {
      results.push({ customId: r.custom_id, output: null, error: r.result.type, usage: emptyUsage(), costUsd: 0 });
      continue;
    }
    const msg = r.result.message;
    const usage: UsageCounts = {
      ...emptyUsage(),
      inputTokens: msg.usage.input_tokens,
      outputTokens: msg.usage.output_tokens,
      cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
    };
    const costUsd = computeCostUsd("anthropic", msg.model, usage, { batch: true });
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let parsed: T | null = null;
    let error: string | undefined;
    try {
      const v = schema.safeParse(trimArraysToSchema(JSON.parse(text), schema));
      if (v.success) parsed = v.data;
      else error = "schema_mismatch";
    } catch {
      error = "invalid_json";
    }
    results.push({ customId: r.custom_id, output: parsed, error, usage, costUsd });
  }
  return { status: "ended", results, model: route.model };
}
