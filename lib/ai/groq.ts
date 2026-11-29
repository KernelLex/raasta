import "server-only";
import OpenAI from "openai";
import { env } from "@/lib/env";
import { AIOutputError } from "./errors";
import { toStrictJsonSchema } from "./json-schema";
import { emptyUsage, type ProviderCall } from "./types";

/**
 * Groq's free plan through its OpenAI-compatible Chat Completions API (DECISIONS.md D-024).
 * Only harvester tasks route here: they read public job posts, never user data.
 * Free-plan limits are per model and per organisation (about 1,000 requests and 200K tokens a day, 8K tokens a
 * minute): the harvester keeps its own daily token budget (lib/harvester/budget.ts) and stops on a 429.
 */
let client: OpenAI | undefined;
function getClient() {
  const e = env();
  if (!e.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set");
  // One retry covers the per-minute token window (retry-after is a few seconds); a daily limit fails fast.
  client ??= new OpenAI({ apiKey: e.GROQ_API_KEY, baseURL: "https://api.groq.com/openai/v1", maxRetries: 1, timeout: 60_000 });
  return client;
}

/**
 * Groq's strict mode checks string length and patterns only after generating, then rejects the whole reply,
 * so those keywords are left out here. zod still validates every reply in runAI.
 */
const POST_CHECK_ONLY = new Set(["maxLength", "minLength", "pattern", "format"]);
export function groqJsonSchema(schema: Parameters<typeof toStrictJsonSchema>[0]): Record<string, unknown> {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) if (!POST_CHECK_ONLY.has(k)) out[k] = strip(v);
    return out;
  };
  return strip(toStrictJsonSchema(schema)) as Record<string, unknown>;
}

export const callGroq: ProviderCall = async (route, request, schema) => {
  const groq = getClient();
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  try {
    completion = await groq.chat.completions.create({
      model: route.model,
      max_completion_tokens: route.maxTokens,
      // gpt-oss models reason before answering; low keeps that to a few dozen tokens per call.
      reasoning_effort: "low",
      messages: [{ role: "system", content: request.system }, ...request.messages.map((m) => ({ role: m.role, content: m.content }))],
      ...(schema ? { response_format: { type: "json_schema" as const, json_schema: { name: "output", schema: groqJsonSchema(schema), strict: true } } } : {}),
    });
  } catch (err) {
    // A reply that broke the schema comes back as HTTP 400 json_validate_failed: an output problem, not an outage.
    if (err instanceof OpenAI.APIError && err.status === 400 && /json_validate_failed|does not match the expected schema/i.test(err.message)) {
      throw new AIOutputError(route.model, "reply did not match the schema");
    }
    throw err;
  }

  const usage = emptyUsage();
  usage.inputTokens = completion.usage?.prompt_tokens ?? 0;
  usage.outputTokens = completion.usage?.completion_tokens ?? 0;
  const choice = completion.choices[0];
  // Groq has no server-side model fallback, so the route's model is the one that answered (and the price key).
  return { text: choice?.message.content ?? "", model: route.model, usage, stopReason: choice?.finish_reason ?? null };
};
