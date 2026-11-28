import "server-only";
import OpenAI from "openai";
import { env } from "@/lib/env";
import { toStrictJsonSchema } from "./json-schema";
import { emptyUsage, type ProviderCall } from "./types";

/**
 * Grok via the xAI Responses API (BUILD.md §8.3). Off while XAI_ENABLED=false (DECISIONS.md D-003);
 * the router then skips straight to the Claude fallback.
 */
let client: OpenAI | undefined;
function getClient() {
  const e = env();
  if (!e.XAI_API_KEY) throw new Error("XAI_API_KEY is not set");
  client ??= new OpenAI({ apiKey: e.XAI_API_KEY, baseURL: "https://api.x.ai/v1", maxRetries: 3 });
  return client;
}


export const callXai: ProviderCall = async (route, request, schema) => {
  const xai = getClient();
  const tools = (route.tools ?? [])
    .filter((t) => t === "web_search" || t === "x_search")
    .map((t) => ({ type: t }) as unknown as OpenAI.Responses.Tool);

  const response = await xai.responses.create({
    model: route.model,
    instructions: request.system,
    input: request.messages.map((m) => ({ role: m.role, content: m.content })),
    max_output_tokens: route.maxTokens,
    ...(tools.length ? { tools } : {}),
    ...(schema
      ? { text: { format: { type: "json_schema" as const, name: "output", schema: toStrictJsonSchema(schema), strict: true } } }
      : {}),
  });

  const usage = emptyUsage();
  usage.inputTokens = response.usage?.input_tokens ?? 0;
  usage.outputTokens = response.usage?.output_tokens ?? 0;
  usage.cacheReadTokens = response.usage?.input_tokens_details?.cached_tokens ?? 0;
  usage.inputTokens -= usage.cacheReadTokens;
  for (const item of response.output ?? []) {
    if (item.type === "web_search_call") usage.webSearches += 1;
  }
  // x_search is billed per post returned; the count is read from the response once a key exists (D-003).

  return { text: response.output_text, model: route.model, usage, stopReason: response.status ?? null };
};
